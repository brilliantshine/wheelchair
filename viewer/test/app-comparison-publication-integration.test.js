'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const { setup, close, thread, api, machinePost } = require('./helpers/app');
const { Hub } = require('../app/hub');
const { strip: stripFollowThrough } = require('../app/follow-through');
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

// Real HTTP boundaries are intercepted; the provider pane alone is scripted.
test('a later fresh lead recovers a dropped ready while another timer delivery is held', { timeout: 35000 }, async t => {
  const { setupRealMachine } = require('./helpers/real-machine');
  const { emptyThread } = require('../app/threads');
  const { needsQueueRetry } = require('../app/sessions');
  const captures = [], ready = [], roster = [];
  let aName, bName, proxy;
  let allowBReady = false;
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ state, instance, project, root }) => {
    const saved = emptyThread({ project, machine: 'hub' });
    aName = `wc-${saved.id}-lead`;
    const at = new Date().toISOString();
    const queue = [{ id: 'seeded-a-queue', text: 'held A message', source: 'user', at }];
    saved.active_lead = aName;
    saved.sessions.push({ name: aName, role: 'lead', cli: 'claude', provider: 'claude', machine: 'hub', live: true, ready: true, status: 'ready', first_message: false, turn_ended: true, queue, created_at: at });
    saved.queues[aName] = queue;
    assert.equal(needsQueueRetry(saved), true, 'A must be a candidate in the first retry pass');
    await new Hub({ stateDir: state }).save(saved);
    instance.sessions[aName] = { name: aName, thread_id: saved.id, role: 'lead', cli: 'claude', status: 'ready', worktree: project, created_at: at };
    await instance.persistSessions();
    const readyText = instance.readyText.bind(instance);
    instance.readyText = (session, pane) => {
      if (session.name === bName && !allowBReady) return false;
      return readyText(session, pane);
    };
    const panes = new Set([aName]);
    const start = instance.startIn.bind(instance);
    instance.startIn = async (input, name, ...rest) => {
      if (name !== aName) bName = name;
      panes.add(name);
      try { return await start(input, name, ...rest); } catch (error) { panes.delete(name); throw error; }
    };
    instance.liveTmux = () => new Set(panes);
    const tmux = instance.tmux.bind(instance), buffers = new Map();
    instance.tmux = (args, options = {}) => {
      const value = flag => args[args.indexOf(flag) + 1];
      if (args[0] === 'load-buffer') buffers.set(value('-b'), options.input);
      if (args[0] === 'paste-buffer') {
        const name = value('-t').replace(/^=/, '').split(':', 1)[0];
        captures.push({ name, text: buffers.get(value('-b')), at: Date.now() });
        buffers.delete(value('-b'));
      }
      return tmux(args, options);
    };
    const handle = instance.handle.bind(instance);
    instance.handle = (req, res) => {
      if (req.url.startsWith('/v1/lead-input/')) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}'); return; }
      if (req.url === '/v1/sessions') roster.push(Date.now());
      return handle(req, res);
    };
    const trace = path.join(root, 'delivery-trace');
    const release = path.join(root, 'delivery-release');
    return { saved, trace, release, env: { WHEELCHAIR_QUEUE_RETRY_MS: '100', NODE_OPTIONS: `--require=${path.join(__dirname, 'helpers/delivery-lock-probe.js')}`, WC_DELIVERY_TRACE: trace, WC_DELIVERY_RELEASE: release, WC_DELIVERY_THREAD: saved.id } };
  } });
  t.after(async () => {
    try {
      await fs.writeFile(ctx.seeded.release, 'release');
      if (proxy) await closeHttpServer(proxy);
    } finally {
      await ctx.close();
    }
  });
  proxy = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (req.url === '/api/machine/events') {
      const event = JSON.parse(body);
      assert.equal(req.headers['x-wheelchair-machine-secret'], ctx.machine.secret);
      if (event.type === 'ready' && event.session === bName) {
        ready.push({ event, at: Date.now() });
        res.writeHead(202, { 'content-type': 'application/json' }).end('{"ok":true}');
        return;
      }
    }
    const upstream = http.request(ctx.server.url + req.url, { method: req.method, headers: req.headers }, reply => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); });
    upstream.on('error', () => res.destroy());
    upstream.end(body);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  ctx.instance.config.hub_url = `http://127.0.0.1:${proxy.address().port}`;
  const wait = async (read, label, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { const value = await read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 25)); }
    assert.fail(label);
  };
  const trace = async () => (await fs.readFile(ctx.seeded.trace, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  assert.equal((await api(ctx, '/threads')).status, 200); // Instantiate the authenticated server's Hub.
  const lock = await wait(async () => (await trace()).find(item => item.kind === 'lock-entered'), 'first retry tick did not acquire A lock', 5000);
  const beforeB = Date.now();
  const b = await thread(ctx, { project: ctx.project, cli: 'claude' });
  assert.ok(b.id, JSON.stringify(b));
  assert.equal(b.sessions[0].name, bName);
  assert.equal(b.sessions[0].ready, false, 'Hub must return B as not ready');
  const readB = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', b.id + '.json'), 'utf8'));
  const bSession = (await readB()).sessions.find(item => item.name === bName);
  assert.equal(bSession.launch_confirmed, true);
  assert.equal(bSession.ready, false);
  assert.equal(bSession.first_message, false, 'B must have no startup prompt');
  const firstMessage = 'first B message';
  const queued = await api(ctx, `/threads/${b.id}/messages`, { method: 'POST', body: { text: firstMessage } });
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  const queuedSession = (await readB()).sessions.find(item => item.name === bName);
  assert.equal(queuedSession.ready, false);
  assert.deepEqual(queuedSession.queue.map(item => item.text), [firstMessage]);
  assert.equal(captures.some(item => item.name === bName), false);
  assert.equal(ready.length, 0);
  const gateOpenedAt = Date.now();
  allowBReady = true;
  const dropped = await wait(() => ready[0], 'B ready was not dropped', 5000);
  assert.equal(dropped.event.thread_id, b.id);
  assert.equal(dropped.event.pane_generation, bSession.pane_generation);
  assert.ok(dropped.event.delivery_id);
  assert.ok(dropped.at >= gateOpenedAt);

  let captured;
  const end = performance.now() + 16000;
  while (performance.now() < end && !captured) {
    captured = captures.find(item => item.name === bName);
    if (!captured) await new Promise(resolve => setTimeout(resolve, 25));
  }
  const ticks = await trace();
  const after = (await readB()).sessions.find(item => item.name === bName);
  const laterTicks = ticks.slice(ticks.findIndex(item => item.kind === 'lock-entered') + 1)
    .filter(item => item.kind === 'tick' && (!captured || item.at <= captured.at));
  const lockReleased = ticks.some(item => ['lock-released', 'lock-expired'].includes(item.kind));
  console.log('delivery-lock evidence', JSON.stringify({ lock, beforeB, launchReady: b.sessions[0].ready, firstMessage: bSession.first_message, queuedBeforeReady: queuedSession.queue.length, gateOpenedAt, laterTicks: laterTicks.length, roster, readyAttempts: ready.length, readyDroppedAt: dropped.at, bQueued: after.queue.length, bReady: after.ready, capturedAt: captured?.at || null, lockReleased }));
  assert.equal(lockReleased, false);
  assert.equal(captures.some(item => item.name === aName), false);
  assert.ok(laterTicks.length >= 2, 'later actual retry ticks ran while A was locked');
  assert.ok(roster.some(at => at >= gateOpenedAt && (!captured || at <= captured.at)), 'actual machine roster read after B became eligible');
  assert.ok(captured, 'B remains queued after dropped ready while A lock is held');
  assert.equal(stripFollowThrough(captured.text), firstMessage);
  assert.ok(lock.at <= beforeB && captured.at >= dropped.at);
  await wait(async () => (await readB()).sessions.find(item => item.name === bName).queue.length === 0, 'B queue did not settle', 3000);
  await wait(async () => {
    const files = await fs.readdir(path.join(ctx.machineState, 'spool', 'events'));
    return !files.some(file => file.endsWith(`-${dropped.event.delivery_id}.json`));
  }, 'B ready did not settle in the machine spool', 3000);
  assert.equal(ready.length, 1, 'the dropped ready was not replayed');
  assert.equal(captures.filter(item => item.name === bName).length, 1);
  assert.equal((await trace()).some(item => ['lock-released', 'lock-expired'].includes(item.kind)), false);
});

test('two real threads progress across a failed event relay and replay one committed completion', { timeout: 45000 }, async t => {
  const { setupRealMachine } = require('./helpers/real-machine');
  const { event } = require('./helpers/app');
  const crypto = require('node:crypto');
  const ctx = await setupRealMachine({ machineOptions: { spoolInterval: 100 }, beforeViewerStart: async () => ({ env: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } }) });
  const service = ctx.instance, panes = new Set(), captures = [], trace = [];
  let proxy, aName, held = true, lost = false;
  t.after(async () => { held = false; if (proxy) await closeHttpServer(proxy); await ctx.close(); });
  const start = service.startIn.bind(service);
  service.startIn = async (input, name, ...rest) => {
    panes.add(name);
    try { return await start(input, name, ...rest); } catch (error) { panes.delete(name); throw error; }
  };
  service.liveTmux = () => new Set(panes);
  const tmux = service.tmux.bind(service), buffers = new Map();
  service.tmux = (args, options = {}) => {
    const value = flag => args[args.indexOf(flag) + 1];
    if (args[0] === 'load-buffer') buffers.set(value('-b'), options.input);
    if (args[0] === 'paste-buffer') {
      const name = value('-t').replace(/^=/, '').split(':', 1)[0];
      captures.push({ name, text: buffers.get(value('-b')), at: performance.now() });
      buffers.delete(value('-b'));
    }
    return tmux(args, options);
  };
  const handle = service.handle.bind(service);
  service.handle = (req, res) => {
    if (req.url.startsWith('/v1/lead-input/')) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}'); return; }
    return handle(req, res);
  };
  proxy = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const input = req.url === '/api/machine/events' ? JSON.parse(body) : null;
    if (input) assert.equal(req.headers['x-wheelchair-machine-secret'], ctx.machine.secret);
    if (input?.type === 'ready') trace.push({ kind: 'ready', session: input.session, at: performance.now() });
    if (input?.session === aName && input.type === 'turn-ended' && held) {
      trace.push({ kind: 'failed', id: input.delivery_id, at: performance.now() });
      res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":"fixture unavailable"}');
      return;
    }
    const upstream = http.request(ctx.server.url + req.url, { method: req.method, headers: req.headers }, async reply => {
      const parts = [];
      for await (const part of reply) parts.push(part);
      const output = Buffer.concat(parts);
      if (input?.session === aName && input.type === 'turn-ended') {
        trace.push({ kind: lost ? 'replay' : 'committed', id: input.delivery_id, status: reply.statusCode, body: JSON.parse(output), at: performance.now() });
        if (!lost) { lost = true; res.destroy(); return; }
      }
      res.writeHead(reply.statusCode, reply.headers).end(output);
    });
    upstream.on('error', () => res.destroy());
    upstream.end(body);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  service.config.hub_url = `http://127.0.0.1:${proxy.address().port}`;
  const wait = async (read, label, ms = 15000) => {
    const end = performance.now() + ms;
    while (performance.now() < end) { const value = await read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 25)); }
    assert.fail(label);
  };
  const a = await thread(ctx, { project: ctx.project, cli: 'claude', message: 'A first' });
  assert.ok(a.id, JSON.stringify(a));
  aName = a.sessions[0].name;
  await wait(() => captures.find(item => item.name === aName && item.text?.includes('A first')), 'A first input missing');
  const upload = await fetch(`${ctx.server.url}/api/threads/${a.id}/uploads?name=note.txt`, { method: 'POST', headers: { 'x-graph-token': ctx.server.token, origin: new URL(ctx.server.url).origin, 'content-type': 'application/octet-stream' }, body: 'real attachment bytes\n' });
  assert.equal(upload.status, 201, await upload.clone().text());
  const attached = (await upload.json()).path;
  assert.deepEqual(await fs.readFile(attached), Buffer.from('real attachment bytes\n'));
  const reference = `[attached: ${attached}]`;
  for (const text of ['A second\n\n' + reference, 'A third']) {
    const response = await api(ctx, `/threads/${a.id}/messages`, { method: 'POST', body: { text } });
    assert.equal(response.status, 202, JSON.stringify(response.body));
  }
  const readA = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', a.id + '.json'), 'utf8'));
  const aQueue = (await readA()).sessions.find(item => item.name === aName).queue;
  assert.deepEqual(aQueue.map(item => item.text), ['A second\n\n' + reference, 'A third']);
  const delivery = crypto.randomUUID();
  const emitted = service.emitEvent({ type: 'turn-ended', session: aName, thread_id: a.id, delivery_id: delivery, turn_end_seq: 1, prepared: true });
  await wait(() => trace.find(item => item.kind === 'failed' && item.id === delivery), 'A event never failed at proxy');
  const b = await thread(ctx, { project: ctx.project, cli: 'claude', message: 'B first' });
  assert.ok(b.id, JSON.stringify(b));
  const bName = b.sessions[0].name;
  const bCapture = await wait(() => captures.find(item => item.name === bName && item.text?.includes('B first')), 'B did not progress while A relay failed');
  assert.equal(stripFollowThrough(bCapture.text), 'B first');
  assert.equal(held, true);
  assert.ok(trace.some(item => item.kind === 'ready' && item.session === bName && item.at < bCapture.at));
  assert.equal(captures.filter(item => item.name === aName).length, 1);
  assert.ok(trace.find(item => item.kind === 'failed').at < bCapture.at);
  held = false;
  await emitted;
  const replay = await wait(() => trace.find(item => item.kind === 'replay' && item.id === delivery), 'committed A event was not replayed');
  assert.ok(trace.some(item => item.kind === 'committed' && item.id === delivery && item.status < 300));
  assert.ok(replay.status < 300);
  assert.equal(replay.body.duplicate, true, JSON.stringify(replay.body));
  await wait(() => captures.find(item => item.name === aName && item.text?.includes(reference)), 'attached A entry missing');
  await wait(async () => {
    const target = (await readA()).sessions.find(item => item.name === aName);
    return target?.queue.length === 1 && target.queue[0].text === 'A third' && target.turn_ended === false;
  }, 'attached A entry did not settle before its turn ended');
  const end = await event(ctx, a.id, aName, 'turn-ended', { turn_end_seq: 2, delivery_id: crypto.randomUUID() });
  assert.ok(end.status < 300, JSON.stringify(end.body));
  await wait(() => captures.find(item => item.name === aName && item.text?.includes('A third')), 'A third entry missing');
  await wait(async () => {
    const saved = await readA();
    return saved.sessions.find(item => item.name === aName)?.queue.length === 0;
  }, 'A queue did not settle');
  const submitted = captures.filter(item => item.name === aName).map(item => stripFollowThrough(item.text));
  assert.deepEqual(submitted, ['A first', 'A second\n\n' + reference, 'A third']);
  assert.deepEqual(await fs.readFile(attached), Buffer.from('real attachment bytes\n'));
});

async function checkInitializedLeadAfterDroppedReady(t, offline) {
  const { setupRealMachine } = require('./helpers/real-machine');
  const { emptyThread } = require('../app/threads');
  const { startSession } = require('../app/sessions');
  const { waitForHubEffect } = require('./helpers/app');
  const captures = [], events = [];
  let allowReady = false, allowRoster = false;
  const ctx = await setupRealMachine({
    machineOptions: { spoolInterval: 100 },
    beforeViewerStart: async ({ state, instance, project }) => {
      const hub = new Hub({ stateDir: state });
      const saved = emptyThread({ project, machine: 'hub', cli: 'claude' });
      const readyText = instance.readyText.bind(instance);
      instance.readyText = (...args) => allowReady && readyText(...args);
      const panes = new Set();
      const start = instance.startIn.bind(instance);
      instance.startIn = async (input, name, ...args) => {
        panes.add(name);
        try { return await start(input, name, ...args); }
        catch (error) { panes.delete(name); throw error; }
      };
      instance.liveTmux = () => new Set(panes);
      const tmux = instance.tmux.bind(instance), buffers = new Map();
      instance.tmux = (args, options = {}) => {
        const value = flag => args[args.indexOf(flag) + 1];
        if (args[0] === 'load-buffer') buffers.set(value('-b'), options.input);
        if (args[0] === 'paste-buffer') {
          captures.push(buffers.get(value('-b')));
          buffers.delete(value('-b'));
        }
        return tmux(args, options);
      };
      const handle = instance.handle.bind(instance);
      instance.handle = (request, response) => {
        if (request.method === 'GET' && request.url === '/v1/sessions' && !allowRoster) {
          return response.writeHead(503, { 'content-type': 'application/json' }).end('{"error":"roster held by fixture"}');
        }
        if (request.url.startsWith('/v1/lead-input/')) {
          return response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}');
        }
        return handle(request, response);
      };
      try {
        await hub.save(saved);
        const lead = await startSession(hub, saved, {
          role: 'lead', cli: 'claude', tier: 'top', worktree: project, branch: 'main', brief: 'Initialized lead fixture',
        });
        assert.equal(lead.first_message, true);
        assert.equal(lead.ready, false);
        return { id: saved.id, name: lead.name, env: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } };
      } finally { await hub.close(); }
    },
  });
  const proxy = http.createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    const body = Buffer.concat(parts);
    if (req.url === '/api/machine/events') {
      const notice = JSON.parse(body);
      events.push(notice);
      if (notice.type === 'ready') return res.writeHead(202, { 'content-type': 'application/json' }).end('{"ok":true}');
    }
    const upstream = http.request(ctx.server.url + req.url, { method: req.method, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    upstream.end(body);
  });
  t.after(async () => { await closeHttpServer(proxy); await ctx.close(); });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  ctx.instance.config.hub_url = `http://127.0.0.1:${proxy.address().port}`;
  const { id, name } = ctx.seeded;
  const read = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', id + '.json'), 'utf8'));
  const text = 'queued input after initialized lead';
  const queued = await api(ctx, `/threads/${id}/messages`, { method: 'POST', body: { text } });
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  allowReady = true;
  await waitForHubEffect(() => events.some(item => item.type === 'ready' && item.session === name), 'the dropped ready event');
  const starting = (await read()).sessions.find(item => item.name === name);
  assert.equal(starting.ready, false);
  const earlier = await machinePost(ctx, '/machine/events', {
    type: 'turn-ended', session: name, thread_id: id, pane_generation: starting.pane_generation,
    session_instance: 'retired-launch', turn_end_seq: 1, delivery_id: 'stale-before-roster',
  });
  assert.equal(earlier.status, 202);
  const pending = (await read()).sessions.find(item => item.name === name);
  assert.notEqual(pending.turn_ended, true);
  assert.equal(pending.queue.length, 1);
  allowRoster = true;
  const ready = await waitForHubEffect(async () => {
    const target = (await read()).sessions.find(item => item.name === name);
    return target?.roster_ready_pending && target;
  }, 'the initialized launch to recover ready from the roster', 15000);
  assert.equal(ready.first_message, true);
  assert.equal(events.filter(item => item.type === 'ready' && item.session === name).length, 1);
  assert.equal(captures.filter(item => item?.includes('Initialized lead fixture')).length, 1);
  assert.equal(captures.some(item => item?.includes(text)), false);

  const stale = await machinePost(ctx, '/machine/events', {
    type: 'turn-ended', session: name, thread_id: id, pane_generation: ready.pane_generation,
    session_instance: 'retired-launch', turn_end_seq: 1, delivery_id: 'stale-initialized-completion',
  });
  assert.equal(stale.status, 202);
  assert.equal((await read()).sessions.find(item => item.name === name).queue.length, 1);
  const { spawn } = require('node:child_process');
  const local = ctx.instance.sessions[name];
  const postStop = generation => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve(__dirname, '../../machine/lib/hook-post.js'),
      ctx.machineState, local.token, 'claude', name], {
      env: { ...process.env, WHEELCHAIR_ACCOUNT: local.account, WHEELCHAIR_PANE_GENERATION: String(generation) },
      stdio: ['pipe', 'ignore', 'inherit'],
    });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error('hook bridge exited with ' + code)));
    child.stdin.end(JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'Initialization complete' }));
  });
  const assertWrongPaneIgnored = async () => {
    await postStop(local.pane_generation + 1);
    await ctx.instance.drainSpool('events');
    assert.equal(ctx.instance.sessions[name].turn_end_seq || 0, 0);
    assert.equal(events.some(item => item.type === 'turn-ended' && item.session === name), false);
  };

  if (offline) {
    await ctx.instance.spool('events', {
      type: 'turn-ended', session: name, session_instance: 'retired-launch',
      origin: { account: local.account, generation: local.pane_generation },
    });
    await ctx.instance.drainSpool('events');
    assert.equal(ctx.instance.sessions[name].turn_end_seq || 0, 0);
    const config = path.join(ctx.machineState, 'machine.json');
    const savedConfig = await fs.readFile(config, 'utf8');
    await fs.writeFile(config, JSON.stringify({ ...JSON.parse(savedConfig), port: 0 }));
    try {
      await assertWrongPaneIgnored();
      await postStop(local.pane_generation);
    } finally {
      await fs.writeFile(config, savedConfig);
    }
    await ctx.instance.drainSpool('events');
  } else {
    await assertWrongPaneIgnored();
    await postStop(local.pane_generation);
  }
  const ended = await waitForHubEffect(() => events.find(item => item.type === 'turn-ended'
    && item.session === name && item.turn_end_seq === 1), 'the real first completion');
  assert.equal(ended.session_instance, ready.session_instance);
  assert.equal(ended.pane_generation, ready.pane_generation);
  assert.equal(ended.turn_end_seq, 1);
  assert.equal(ended.submission, undefined);
  const settled = await waitForHubEffect(async () => {
    const saved = await read();
    const target = saved.sessions.find(item => item.name === name);
    return saved.delivered_ids.includes(ended.delivery_id) && target.queue.length === 0 && target;
  }, 'the first queued user input to settle');
  assert.equal(settled.roster_ready_pending, undefined);
  assert.deepEqual(captures.filter(item => item?.includes(text)).map(stripFollowThrough), [text]);
  assert.equal(captures.filter(item => item?.includes('Initialized lead fixture')).length, 1);
}

test('a dropped ready for an initialized lead releases its queue after the real first completion only', { timeout: 35000 }, async t => {
  await checkInitializedLeadAfterDroppedReady(t, false);
});

test('an initialized lead recovers dropped ready and its first completion from the offline bridge spool', { timeout: 35000 }, async t => {
  await checkInitializedLeadAfterDroppedReady(t, true);
});

test('comparison checks resolve a unique approved render at the pinned revision only', async () => {
  const { checkPairs } = require('../app/comparison-publication');
  const project = await require('../../test-support/run-dir').makeTemp('approved-render-');
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd: project }).toString().trim();
  git('init', '-q');
  const file = path.join(project, 'docs/plans/feature/artifacts/header.html');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '<h1>Header</h1>');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
  await fs.unlink(file);
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const sharer = { name: 'sub', role: 'sub-lead', live: true, local_run_id: 'run', comparison_build: build };
  const result = { id: 'result', machine: 'hub', binding: { started_by: 'sub', run_id: 'run', approval_id: 'approval', revision: git('rev-parse', 'HEAD') } };
  const approval = { group_id: 'group', version_id: 'version', question_id: 'question' };
  const question = { kind: 'question', id: 'question', mockups: { ...approval, members: [{ id: 'header-id' }] } };
  const card = { id: 'header-id', kind: 'artifact', plan: 'feature', artifact: 'header', format: 'mockup', width: 390, height: 844 };
  const saved = { id: 'thread', project, slug: 'feature', machine: 'hub', sessions: [sharer], comparison_build: build, local_run_id: 'run',
    cards: [question, card], gallery: { agreements: {} }, _comparison_results: [result] };
  const hub = { client: { authenticatedMachine: async () => 'hub' }, thread: async () => saved };
  const check = async () => (await checkPairs(hub, {}, { thread_id: 'thread', local_run_id: 'run', sharing_session: 'sub',
    result_id: 'result', entries: [{ id: 'screen', hint: 'header', mockup: { unavailable: 'invalid mockup reference' } }] })).entries[0];
  assert.equal((await check()).state, 'refused');
  saved.gallery.agreements.question = approval;
  assert.deepEqual(await check(), { id: 'screen', state: 'available', member_id: 'header-id' });
  saved.cards.push({ ...card, id: 'duplicate' });
  question.mockups.members.push({ id: 'duplicate' });
  assert.equal((await check()).state, 'refused');
});
