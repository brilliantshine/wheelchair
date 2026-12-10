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
  const proxy = http.createServer(async (req, res) => {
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
  t.after(async () => { releaseProof?.(); await close(ctx); await closeHttpServer(proxy); });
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
  const added = await machinePost(ctx, route, payload);
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal(added.body.receipt.entries[0].built_status, 'available');
  assert.equal(added.body.receipt.entries[0].mockup_status, 'unavailable');
  const imageId = added.body.receipt.entries[0].screenshot_card_id;
  const posted = await hub.thread(made.id);
  assert.equal(posted.cards.find(c => c.id === imageId).session, sharer.name);
  for (const suffix of ['', '?compact=1']) {
    const chat = await api(ctx, '/threads/' + made.id + '/chat' + suffix);
    assert.equal(chat.status, 200);
    assert.match(JSON.stringify(chat.body), new RegExp(imageId));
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
  releaseProof();
  assert.equal((await concurrent).status, 409);
  assert.deepEqual((await machinePost(ctx, route, payload)).body, added.body);
  assert.equal((await machinePost(ctx, route, { ...payload, summary: 'Changed.' })).status, 409);
});
