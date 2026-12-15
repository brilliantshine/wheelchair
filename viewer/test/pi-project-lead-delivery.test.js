'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { api, event, machinePost, waitForHubEffect } = require('./helpers/app');
const { piEditorSubmit } = require('./helpers/pi-editor');
const { startMachine } = require('./helpers/app-machine');
const { makeDir, startServer } = require('./helpers/server');
const { emptyThread } = require('../app/threads');
const { Hub } = require('../app/hub');
const pi = require('../../connectors').hub('pi');
const { splitFollowTrailer, followHash } = require('../../connectors/hub-common');
const { closeHttpServer, trackHttpConnections } = require('../../test-support/http-teardown');

const native = (id, role, text) => JSON.stringify({
  type: 'message', id, timestamp: new Date().toISOString(), message: { role, content: [{ type: 'text', text }] },
}) + '\n';

async function fixture(t, { projectLead = true } = {}) {
  const state = await makeDir('pi-project-lead-');
  const uploadsDir = path.join(state, 'fake-machine', 'uploads');
  const machine = await startMachine('pi-fixture-secret', { uploadsDir });
  const attempts = [], receipts = new Map();
  const transcriptReads = [];
  let beforeSubmit, beforeTranscript;
  const proxy = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://machine');
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      const answer = (body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (url.pathname === '/v1/uploads/resolve') {
        const { thread_id, files } = JSON.parse(bytes);
        const paths = files.map(file => ({ file, path: path.join(uploadsDir, thread_id, file) }));
        await Promise.all(paths.map(item => fs.access(item.path)));
        return answer({ files: paths });
      }
      if (url.pathname === '/v1/uploads/handoff') {
        const { source_thread_id, target_thread_id, files } = JSON.parse(bytes);
        await fs.mkdir(path.join(uploadsDir, target_thread_id), { recursive: true });
        const copied = await Promise.all(files.map(async (file, index) => {
          const name = `${index + 1}-copied-${file}`;
          const target = path.join(uploadsDir, target_thread_id, name);
          await fs.copyFile(path.join(uploadsDir, source_thread_id, file), target);
          return { file: name, path: target };
        }));
        return answer({ files: copied });
      }
      if (req.method === 'POST' && url.pathname === `/v1/sessions/${lead.name}/submit`) {
        const submitted = JSON.parse(bytes);
        attempts.push(submitted);
        if (await beforeSubmit?.(submitted) === 'drop') return res.destroy();
        receipts.set(submitted.submit_id, 'running');
        return answer({ ok: true });
      }
      if (req.method === 'GET' && url.pathname.startsWith(`/v1/sessions/${lead.name}/submit/`)) {
        const id = url.pathname.split('/').at(-1);
        return answer({ submission: { id, state: receipts.get(id) || 'unknown' } });
      }
      if (url.pathname === `/v1/sessions/${lead.name}/transcript`) {
        transcriptReads.push(url.searchParams.get('known'));
        if (beforeTranscript) {
          const wait = beforeTranscript;
          beforeTranscript = undefined;
          await wait();
        }
      }
      const response = await fetch(`http://127.0.0.1:${machine.port}${req.url}`, {
        method: req.method, headers: req.headers, ...(req.method === 'GET' ? {} : { body: bytes }),
      });
      res.writeHead(response.status, { 'content-type': response.headers.get('content-type') || 'application/json' });
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { res.writeHead(500).end(JSON.stringify({ error: error.message })); }
  });
  const sockets = trackHttpConnections(proxy);
  t.after(async () => {
    await closeHttpServer(proxy, sockets);
    await machine.stop();
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const record = { ...emptyThread({ machine: 'hub', project: '/tmp/project' }), project_lead: projectLead, provider: 'openrouter', cli: 'pi' };
  const lead = { name: `wc-${record.id}-lead`, thread_id: record.id, role: 'lead', cli: 'pi', provider: 'openrouter',
    status: 'ready', ready: true, live: true, turn_ended: true, queue: [], created_at: record.created_at, session_instance: 'pi-fixture' };
  record.sessions.push(lead);
  machine.sessions.set(lead.name, { ...lead, running: true, transcript: '', transcriptGeneration: 'pi-native-fixture' });
  await fs.writeFile(path.join(state, 'settings.json'), JSON.stringify({ project_leads: 'on' }));
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: machine.secret },
  }));
  const file = path.join(state, 'threads', record.id + '.json');
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, JSON.stringify(record));
  const ctx = { state, machine, server: await startServer({ stateDir: state }) };
  t.after(() => ctx.server.stop());
  const root = `/threads/${record.id}`;
  const append = (...rows) => { machine.sessions.get(lead.name).transcript += rows.join(''); };
  return {
    async appendSubmit(id, attempt, answer) {
      append(native(id, 'user', await piEditorSubmit(attempt.text)), native(id + '-reply', 'assistant', answer));
    },
    async restart() {
      await ctx.server.stop();
      ctx.server = await startServer({ stateDir: state });
    },
    ctx, root, state, record, lead, attempts, receipts, uploadsDir, transcriptReads,
    get stored() { return fs.readFile(file, 'utf8').then(JSON.parse); },
    async update(change) {
      const current = await this.stored;
      change(current);
      await fs.writeFile(file, JSON.stringify(current));
    },
    onSubmit(callback) { beforeSubmit = callback; },
    onNextTranscript(callback) { beforeTranscript = callback; },
    append,
    rotateTranscript() { machine.sessions.get(lead.name).transcriptGeneration += '-next'; },
    async upload(name, id = record.id) {
      const url = `${ctx.server.url}/api/threads/${id}/uploads?name=${encodeURIComponent(name)}`;
      const response = await fetch(url, { method: 'POST', headers: { 'x-graph-token': ctx.server.token, origin: new URL(url).origin,
        'content-type': 'application/octet-stream' }, body: name });
      const uploaded = await response.json();
      assert.equal(response.status, 201, JSON.stringify(uploaded));
      return uploaded;
    },
    send(text, files) { return api(ctx, root + '/messages', { method: 'POST', body: { text, attachment_refs: files.map(item => item.ref) } }); },
  };
}

async function projections(f, check, { coldBoth = false } = {}) {
  for (const [index, suffix] of ['', '?compact=1', '', '?compact=1'].entries()) {
    if (coldBoth && index < 2) f.rotateTranscript();
    const chat = await api(f.ctx, f.root + '/chat' + suffix);
    assert.equal(chat.status, 200, JSON.stringify(chat.body));
    const rows = suffix ? chat.body.page.rows.map(row => row.item) : chat.body.items;
    assertPrivate(f, chat.body);
    check(rows.filter(Boolean));
  }
}

function assertPrivate(f, body) {
  const wire = JSON.stringify(body);
  assert.ok(!wire.includes(f.uploadsDir), 'machine upload path in projection');
  assert.doesNotMatch(wire, /_file_delivery|_transcript_record|legacy_submit_id|wc-pi-[0-9a-f]{48}/);
}

function turns(rows) {
  return rows.filter(row => ['human', 'assistant', 'context'].includes(row.type));
}

function expectedHuman(text, files) {
  return { type: 'human', text, attachments: files.map(({ file, name }) => ({ file, name })) };
}

function contents(rows) {
  return turns(rows).map(({ type, text, attachments }) => ({ type, text, ...(attachments ? { attachments } : {}) }));
}

for (const [name, body] of [
  ['leading and trailing whitespace', '  Ask about the file  \n'],
  ['tabs at the start, inside and end', '\tStart\t inside\t'],
  ['indented literal role prefix', '  [wc:role] literal question'],
  ['indented literal restart prefix', '  [wc:context restart] literal question'],
  ['indented literal sender and attachment line', '  [wc:from x] literal question\n\n[attached: /typed/literal.txt]'],
  ['long paste and literal paste marker', '  [paste #1 +12 lines]\r\n' + ('long\tline ' + 'a'.repeat(94) + '\n').repeat(11)],
  ['file only', ''],
]) {
  test(`Pi direct Send preserves ${name}`, { timeout: 20000 }, async t => {
    const f = await fixture(t);
    const a = await f.upload('alpha.txt'), b = await f.upload('beta.txt');
    const files = [b, a];
    f.append(native('neighbor', 'user', 'Typed next to the upload'), native('neighbor-reply', 'assistant', 'Neighbor answer'));
    const sent = await f.send(body, files);
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    await f.appendSubmit('delivered', f.attempts[0], 'Real file answer');
    await projections(f, rows => assert.deepEqual(contents(rows), [
      expectedHuman('Typed next to the upload', []), { type: 'assistant', text: 'Neighbor answer' },
      expectedHuman(body, files), { type: 'assistant', text: 'Real file answer' },
    ]), { coldBoth: true });
  });
}

test('Pi direct Send preserves the timeline before and after settlement and Hub restart', { timeout: 25000 }, async t => {
  const f = await fixture(t);
  const a = await f.upload('alpha.txt'), b = await f.upload('beta.txt');
  const files = [b, a];
  const plain = '  Ask about the files.\tPlease.\n\n[attached: /typed/literal.txt]  \n';
  const literal = '  [wc:role] literal\tquestion  \n';
  const repeated = ['  [wc:context restart] literal\tquestion', '[wc:context restart] literal    question  '];
  f.append(native('role', 'user', '[wc:role] project role'), native('hidden', 'assistant', 'private role reply'));
  const first = await f.send(plain, files);
  assert.equal(first.status, 202, JSON.stringify(first.body));
  assert.equal(f.attempts.length, 1);
  const fallback = expectedHuman(plain, files);
  await projections(f, rows => assert.deepEqual(contents(rows), [fallback]));
  await f.appendSubmit('u1', f.attempts[0], 'first answer');
  const expected = [fallback, { type: 'assistant', text: 'first answer' }];
  await projections(f, rows => {
    assert.deepEqual(contents(rows), expected);
    assert.equal(turns(rows)[0].id, first.body.id);
  }, { coldBoth: true });
  for (const file of files) {
    const url = new URL(`/api${f.root}/files/${encodeURIComponent(file.file)}`, f.ctx.server.url);
    url.searchParams.set('token', f.ctx.server.token);
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), file.name);
  }

  let release;
  const hold = new Promise(resolve => { release = resolve; });
  t.after(release);
  f.onSubmit(async input => {
    if (f.attempts.length !== 2) return;
    await f.appendSubmit('u2', input, 'actual role answer');
    await hold;
    return 'drop';
  });
  assert.equal((await event(f.ctx, f.record.id, f.lead.name, 'turn-ended')).status, 202);
  let releaseTranscript, transcriptRequested = false;
  const transcriptHold = new Promise(resolve => { releaseTranscript = resolve; });
  t.after(releaseTranscript);
  f.onNextTranscript(() => { transcriptRequested = true; return transcriptHold; });
  const staleChat = api(f.ctx, f.root + '/chat?compact=1');
  await waitForHubEffect(() => transcriptRequested, 'chat holding its pre-send snapshot');
  const sending = f.send(literal, files);
  const second = await waitForHubEffect(() => f.attempts[1], 'pending Pi dispatch');
  await waitForHubEffect(() => f.ctx.machine.sessions.get(f.lead.name).transcript.includes('u2-reply'), 'Pi native role row');
  const queue = (await f.stored).sessions[0].queue;
  assert.equal(queue[0]._file_delivery?.payload, second.text);
  assert.equal(queue[0]._file_delivery?.submit_id, second.submit_id);
  assert.notEqual(queue[0]._file_delivery?.correlation, second.submit_id);
  const secondExpected = [...expected, expectedHuman(literal, files), { type: 'assistant', text: 'actual role answer' }];
  releaseTranscript();
  const stale = await staleChat;
  assert.equal(stale.status, 200);
  assertPrivate(f, stale.body);
  assert.deepEqual(contents(stale.body.page.rows.map(row => row.item).filter(Boolean)), secondExpected);
  await projections(f, rows => assert.deepEqual(contents(rows), secondExpected), { coldBoth: true });
  for (const route of ['/threads', '/threads?view=list']) assertPrivate(f, (await api(f.ctx, route)).body);
  const hub = new Hub({ stateDir: f.state });
  try { assertPrivate(f, await hub.state.pollingThread(f.record.id)); } finally { await hub.close(); }
  assert.equal((await f.stored).sent.length, 1, 'chat evidence must not acknowledge delivery');
  release();
  assert.equal((await sending).status, 202);
  await f.restart();
  assert.equal((await f.stored).sent.length, 1, 'uncertain Send is still pending after restart');
  await projections(f, rows => assert.deepEqual(contents(rows), secondExpected), { coldBoth: true });
  f.receipts.set(second.submit_id, 'done');
  await waitForHubEffect(async () => (await f.stored).sent.find(entry => entry.submit_id === second.submit_id), 'machine receipt settlement');
  assert.equal(f.attempts.length, 2, 'receipt settled without a second paste');
  await projections(f, rows => assert.deepEqual(contents(rows), secondExpected), { coldBoth: true });
  await f.restart();
  await projections(f, rows => assert.deepEqual(contents(rows), secondExpected), { coldBoth: true });

  for (const [index, body] of repeated.entries()) {
    if (index) assert.equal((await event(f.ctx, f.record.id, f.lead.name, 'turn-ended')).status, 202);
    const chosen = [files[index]];
    const sent = await f.send(body, chosen);
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    const attempt = f.attempts[2 + index];
    assert.ok(attempt, 'repeat was dispatched');
    await f.appendSubmit(`r${index}`, attempt, `restart text answer ${index}`);
    secondExpected.push(expectedHuman(body, chosen), { type: 'assistant', text: `restart text answer ${index}` });
    await projections(f, rows => {
      assert.deepEqual(contents(rows), secondExpected);
      assert.equal(turns(rows).at(-2).id, sent.body.id);
    });
  }
  assert.notEqual(f.attempts[2].text, f.attempts[3].text);
  const ambiguous = f.attempts[3];
  await f.appendSubmit('duplicate', ambiguous, 'separate reply');
  const checkAmbiguous = rows => {
    const repeats = turns(rows).filter(row => row.type === 'human' && row.text === repeated[1]);
    assert.equal(repeats.length, 3);
    assert.equal(repeats.filter(row => row.submit_id === ambiguous.submit_id).length, 1);
    assert.ok(turns(rows).some(row => row.text === 'separate reply'));
    assert.equal(turns(rows).some(row => row.type === 'context'), false);
  };
  await projections(f, checkAmbiguous);
  // A later coordinate cannot override this submit's duplicate native matches.
  await f.update(record => {
    record.sent.find(entry => entry.submit_id === ambiguous.submit_id).transcript_record = {
      uuid: 'duplicate', conversation_id: f.lead.name,
    };
  });
  await projections(f, checkAmbiguous, { coldBoth: true });
});

test('an uncertain Pi submit reuses the same private payload on retry', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const file = await f.upload('retry.txt');
  f.onSubmit(async attempt => {
    if (f.attempts.length !== 1) return;
    await f.appendSubmit('accepted-once', attempt, 'Retry answer');
    return 'drop';
  });
  const body = '  Retry this\tfile  \n';
  const sent = await f.send(body, [file]);
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  const attempt = f.attempts[0];
  const pending = await f.stored;
  assert.equal(pending.sent.length, 0);
  assert.equal(pending.sessions[0].queue[0]._file_delivery?.payload, attempt.text);
  const chat = await api(f.ctx, f.root + '/chat');
  const token = chat.body.thread.sessions[0].delivery?.retry_token;
  assert.ok(token, 'the failed response offers a retry');
  const retry = await api(f.ctx, f.root + '/retry-delivery', { method: 'POST', body: { retry_token: token } });
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.deepEqual(f.attempts, [attempt, attempt]);
  await projections(f, rows => assert.deepEqual(contents(rows), [
    expectedHuman(body, [file]), { type: 'assistant', text: 'Retry answer' },
  ]), { coldBoth: true });
});

test('a real project-lead file handoff binds the ordinary Pi lead transcript', { timeout: 20000 }, async t => {
  const f = await fixture(t, { projectLead: false });
  const source = { ...emptyThread({ machine: 'hub', project: f.record.project }), project_lead: true };
  const sourceLead = { ...f.lead, name: `wc-${source.id}-lead`, thread_id: source.id };
  source.sessions.push(sourceLead);
  f.ctx.machine.sessions.set(sourceLead.name, { ...sourceLead, running: true });
  const sourceFile = path.join(f.state, 'threads', source.id + '.json');
  await fs.writeFile(sourceFile, JSON.stringify(source));
  const a = await f.upload('source-a.txt', source.id), b = await f.upload('source-b.txt', source.id);
  source.sent = [{
    to: sourceLead.name, source: 'user', queue_id: 'source-message', submit_id: 'source-submit',
    at: source.created_at, text: 'Files to share', raw_text: 'Files to share', attachments: [a, b],
  }];
  await fs.writeFile(sourceFile, JSON.stringify(source));
  const text = '  \t[wc:context restart] literal\n\n[attached: /typed/handoff-example.txt]  \n';
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  t.after(release);
  f.onSubmit(async attempt => {
    await f.appendSubmit('handoff', attempt, 'actual handoff answer');
    await hold;
  });
  const sent = machinePost(f.ctx, '/machine/project-lead', {
    action: 'message', calling_session: sourceLead.name, thread: f.record.id,
    operation_key: 'pi-handoff-1', text, attachment_refs: [b.ref, a.ref],
  });
  const attempt = await waitForHubEffect(() => f.attempts[0], 'Pi handoff dispatch');
  await waitForHubEffect(() => f.ctx.machine.sessions.get(f.lead.name).transcript.includes('handoff-reply'), 'Pi handoff native row');
  const pending = (await f.stored).sessions[0].queue[0];
  assert.equal(pending._file_delivery?.payload, attempt.text);
  assert.equal(pending.raw_text, text);
  assert.ok(attempt.text.startsWith(`[wc:project-lead] ${text}\n\n[attached: ${pending.attachments[0].path}]`));
  const check = rows => {
    assert.deepEqual(contents(rows), [expectedHuman(text, pending.attachments), { type: 'assistant', text: 'actual handoff answer' }]);
    const human = turns(rows)[0];
    assert.equal(human.by, 'project-lead');
    assert.equal(human.queue_id, pending.id);
  };
  await projections(f, check, { coldBoth: true });
  assert.equal((await f.stored).sent.length, 0);
  const nextRead = f.transcriptReads.length;
  release();
  const response = await sent;
  assert.equal(response.status, 200, JSON.stringify(response.body));
  await waitForHubEffect(async () => (await f.stored).sent.find(item => item.submit_id === attempt.submit_id), 'Pi handoff receipt');
  await projections(f, check);
  assert.ok(f.transcriptReads[nextRead]?.startsWith('pi-native-fixture'), 'sent handoff reused the warm active transcript proof');
  await projections(f, check, { coldBoth: true });

  // Similar user text and ordinary upload syntax alone cannot reserve Pi file proof.
  f.onSubmit(null);
  assert.equal((await event(f.ctx, f.record.id, f.lead.name, 'turn-ended')).status, 202);
  const ordinary = '[wc:project-lead] Ordinary input\n\n[attached: /typed/local.txt]';
  const ordinaryResponse = await f.send(ordinary, []);
  assert.equal(ordinaryResponse.status, 202);
  const ordinarySubmit = splitFollowTrailer(f.attempts[1].text);
  assert.equal(ordinarySubmit.text, ordinary);
  assert.equal((await f.stored).follow_publication[followHash(ordinarySubmit.trailer)], 'chat');
  assert.equal((await f.stored).sent.at(-1)._file_delivery, undefined);
});

test('old Pi file history preserves separate replies and ordinary transcript controls', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const file = await f.upload('older.txt');
  const text = '  [wc:role] old\tfile question  ';
  const payload = `${text}\n\n[attached: ${file.path}]`;
  const forged = pi.fileDeliveryMarker('0'.repeat(48));
  await f.update(record => {
    record.sent.push({ source: 'user', to: f.lead.name, submit_id: 'older-submit', queue_id: 'older-queue',
      raw_text: text, text: payload, attachments: [file], at: record.created_at });
  });
  const editorText = await piEditorSubmit(payload);
  assert.notEqual(editorText, payload);
  f.append(
    native('real-role', 'user', '[wc:role] actual role setup' + forged),
    native('private', 'assistant', 'hidden role reply'),
    native('old-one', 'user', editorText),
    native('old-answer-one', 'assistant', 'first old answer'),
    native('old-two', 'user', editorText),
    native('old-answer-two', 'assistant', 'second old answer'),
    native('real-from', 'user', '[wc:from other] actual control'),
    native('real-from-reply', 'assistant', 'hidden sender reply'),
    native('restart', 'user', '[wc:context restart]\n{}'),
    native('real-answer', 'assistant', 'real restart reply'),
    native('unrelated', 'user', 'typed directly\n\n[attached: /some/unverified/file.txt]'),
  );
  await projections(f, rows => {
    const timeline = turns(rows);
    assert.equal(timeline.filter(row => row.type === 'human' && row.text === text).length, 3);
    assert.deepEqual(timeline.filter(row => row.submit_id).map(row => row.submit_id), ['older-submit']);
    assert.deepEqual(timeline.filter(row => row.type === 'assistant').map(row => row.text),
      ['first old answer', 'second old answer', 'real restart reply']);
    assert.deepEqual(timeline.filter(row => row.type === 'context').map(row => row.text), ['Lead restarted']);
    assert.equal(timeline.at(-1).text, 'typed directly\n\n[attached: /some/unverified/file.txt]');
  });
});

test('Pi keeps the recorded publication hash in warm full and compact chat', { timeout: 20000 }, async t => {
  const f = await fixture(t);
  const file = await f.upload('publication.txt');
  const correlation = '2'.repeat(48);
  const text = `  [wc:role] literal wc-pi-${correlation}  \t`;
  const payload = `${text}\n\n[attached: ${file.path}]\n\n[wc:style]\nSaved\tstyle  \n${pi.fileDeliveryMarker(correlation)}`
    + '\n\n[wc:follow-through]\nref: publication\tdetail';
  const hash = followHash(splitFollowTrailer(payload).trailer);
  await f.update(record => {
    record.follow_publication = { [hash]: 'chat' };
    record.sent.push({ source: 'user', to: f.lead.name, submit_id: 'publication-submit', queue_id: 'publication-entry',
      at: record.created_at, text, raw_text: text, attachments: [file],
      _file_delivery: { thread: record.id, machine: record.machine, session: f.lead.name, session_instance: f.lead.session_instance,
        entry_id: 'publication-entry', submit_id: 'publication-submit', correlation, payload } });
  });
  await f.appendSubmit('publication', { text: payload }, `Real reply wc-pi-${correlation}`);
  const human = expectedHuman('  [wc:role] literal [private]  \t', [file]);
  const reply = { type: 'assistant', text: 'Real reply [private]' };
  await projections(f, rows => assert.deepEqual(contents(rows), [human, reply]), { coldBoth: true });
  for (const [visibility, expected] of [['input', [human]], ['replies', [reply]], ['private', []]]) {
    await f.update(record => { record.follow_publication[hash] = visibility; });
    const readIndex = f.transcriptReads.length;
    await projections(f, rows => assert.deepEqual(contents(rows), expected));
    assert.equal(f.transcriptReads[readIndex], null, 'the recorded hash invalidates the cached parse');
    assert.ok(f.transcriptReads[readIndex + 1], 'the next read can reuse the updated parse');
  }
});

test('Pi preserves literal attachment lines and unbound references beside receipt-proved deliveries', async () => {
  const session = { name: 'wc-pi-literal-lead' };
  const thread = { id: 'literal', machine: 'remote', project_lead: true };
  const correlation = '3'.repeat(48);
  const lookalike = pi.fileDeliveryMarker('4'.repeat(48));
  const file = { path: '/remote/uploads/10-note.txt', file: '10-note.txt', name: 'note.txt' };
  const literal = `[attached: ${file.path}]`;
  const text = `  My file\tinstructions\n\n${literal}${lookalike}`;
  const payload = `${text}\n\n${literal}${pi.fileDeliveryMarker(correlation)}`;
  const entry = { source: 'user', raw_text: text, attachments: [file], submit_id: 'submit', id: 'entry',
    _file_delivery: { thread: thread.id, machine: thread.machine, session: session.name,
      session_instance: null, entry_id: 'entry', submit_id: 'submit', correlation, payload } };
  const view = { ...thread, legacyFileDelivery: pi.fileDeliveryView(thread, session, [], [entry]) };
  const ordinary = `Typed directly\n\n${literal}${lookalike}`;
  const ordinaryReply = `Ordinary path ${file.path} and ${lookalike.trim()}`;
  const first = native('ordinary-user', 'user', ordinary) + native('ordinary-reply', 'assistant', ordinaryReply)
    + native('unique', 'user', await piEditorSubmit(payload)) + native('bound-reply', 'assistant', `Receipt wc-pi-${correlation}`)
    + native('real-context', 'user', `[wc:context succession] {"predecessor":{"name":"wc-pi-${correlation}"}}`);
  const second = native('duplicate', 'user', await piEditorSubmit(payload)) + native('separate-reply', 'assistant', 'another reply');
  const state = pi.createChatState();
  const pending = pi.appendChat(state, first, 0, view, session.name);
  const expected = [ordinary, ordinaryReply, text, 'Receipt [private]', 'Lead took over from [private] (account change)'];
  assert.deepEqual(pending.map(row => row.text), expected);
  assert.equal(pending[2].submit_id, 'submit');
  const ambiguous = pi.appendChat(state, second, Buffer.byteLength(first), view, session.name);
  assert.deepEqual(ambiguous.map(row => row.text), [...expected, text, 'another reply']);
  assert.ok(ambiguous.every(row => !row.submit_id && !row._transcript_record?.legacy_submit_id));
  assert.deepEqual(ambiguous, pi.parseChat(first + second, view, session.name));
});
