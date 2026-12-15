'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { api, thread } = require('./helpers/app.js');
const { setupRealMachine } = require('./helpers/real-machine.js');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('archive through the hub cancels a stalled upload to the real machine', { timeout: 90000 }, async () => {
  const context = await setupRealMachine();
  let request;
  try {
    const made = await thread(context, { project: context.project, cli: 'claude' });
    assert.ok(made.id, JSON.stringify(made));
    assert.ok(made.sessions.some(session => session.role === 'lead' && session.live));
    const leadOnMachine = () => Object.values(context.instance.sessions).some(session => session.thread_id === made.id && session.role === 'lead');
    const leadDeadline = Date.now() + 15000;
    while (!leadOnMachine() && Date.now() < leadDeadline) await delay(20);
    if (!leadOnMachine()) {
      const { Hub } = require('../app/hub.js');
      const hubThread = await new Hub({ stateDir: context.state }).thread(made.id);
      const hubSessions = hubThread.sessions.map(({ name, live, status, waiting_reason }) => ({ name, live, status, waiting_reason }));
      const machineSessions = Object.values(context.instance.sessions).map(({ name, thread_id, role, status }) => ({ name, thread_id, role, status }));
      assert.ok(leadOnMachine(), `machine has the lead; hub sessions: ${JSON.stringify(hubSessions)}; machine sessions: ${JSON.stringify(machineSessions)}`);
    }
    const base = `${context.server.url}/api/threads/${made.id}`;
    const headers = { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' };
    const bytes = Buffer.from('small upload through the hub');
    const uploaded = await fetch(`${base}/uploads?name=small.bin`, { method: 'POST', headers, body: bytes });
    assert.equal(uploaded.status, 201);
    const stored = (await uploaded.json()).path;
    const uploads = path.join(context.machineState, 'uploads', made.id);
    assert.equal(path.dirname(stored), uploads);
    assert.deepEqual(await fs.readFile(stored), bytes);

    let settled = false;
    const outcome = new Promise(resolve => {
      request = http.request(`${base}/uploads?name=slow.bin`, { method: 'POST', headers: { ...headers, 'content-length': 1024 * 1024 } }, response => {
        response.resume();
        response.on('end', () => resolve({ status: response.statusCode }));
        response.on('error', error => resolve({ error }));
      });
      request.on('error', error => resolve({ error }));
      request.write(Buffer.alloc(4096));
    });
    outcome.then(() => { settled = true; });
    const deadline = Date.now() + 15000;
    while (!(await fs.readdir(uploads)).some(name => name.endsWith('.part'))) {
      assert.ok(Date.now() < deadline, 'upload reached the machine');
      await delay(20);
    }
    await delay(5200);
    assert.ok((await fs.readdir(uploads)).some(name => name.endsWith('.part')), 'upload remains on the machine');
    assert.equal(settled, false, 'upload is still pending');
    const started = Date.now();
    const archived = await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.ok(Date.now() - started < 25000, 'archive completed in under 25 seconds');
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    assert.equal((await api(context, `/threads/${made.id}/chat`)).body.thread.archived, true);
    let result;
    outcome.then(value => { result = value; });
    const outcomeDeadline = Date.now() + 15000;
    while (!result && Date.now() < outcomeDeadline) await delay(20);
    result ||= { timeout: true };
    assert.ok(result.status === 409 || result.error, `upload did not end with 409 or a dropped connection: ${JSON.stringify(result)}`);
    await assert.rejects(fs.access(uploads), { code: 'ENOENT' });
  } finally {
    request?.destroy();
    await context.close();
  }
});

for (const status of ['waiting', 'starting']) test(`a lead still ${status} takes uploads on the real machine`, { timeout: 30000 }, async () => {
  const { Hub } = require('../app/hub.js');
  const context = await setupRealMachine();
  try {
    const made = await thread(context, { project: context.project, cli: 'claude' });
    // Stand in for a lead not yet on the machine: the hub has its record, the machine nothing yet.
    const hub = new Hub({ stateDir: context.state });
    const stored = await hub.thread(made.id);
    const lead = stored.sessions.find(session => session.role === 'lead');
    lead.status = status;
    await hub.save(stored);
    delete context.instance.sessions[lead.name];
    const base = `${context.server.url}/api/threads/${made.id}`;
    const headers = { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' };
    const uploaded = await fetch(`${base}/uploads?name=early.txt`, { method: 'POST', headers, body: Buffer.from('early') });
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const stored2 = (await uploaded.json()).path;
    assert.equal(path.dirname(stored2), path.join(context.machineState, 'uploads', made.id));
    assert.equal(await fs.readFile(stored2, 'utf8'), 'early');
  } finally { await context.close(); }
});

test('archiving an unopened saved stub removes its machine uploads', { timeout: 30000 }, async () => {
  const context = await setupRealMachine();
  try {
    const made = (await api(context, '/threads', { method: 'POST', body: { project: context.project, stub: true, message: 'Saved', files: 1 } })).body;
    assert.deepEqual(made.sessions, []);
    const base = `${context.server.url}/api/threads/${made.id}`;
    const headers = { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' };
    const uploaded = await fetch(`${base}/uploads?name=idea.txt`, { method: 'POST', headers, body: 'idea' });
    assert.equal(uploaded.status, 201);
    const stored = (await uploaded.json()).path;
    assert.equal(await fs.readFile(stored, 'utf8'), 'idea');
    assert.equal((await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} })).status, 200);
    await assert.rejects(fs.access(stored), { code: 'ENOENT' });
  } finally { await context.close(); }
});

test('project lead accepts an upload before starting a session', { timeout: 30000 }, async () => {
  const context = await setupRealMachine();
  try {
    await thread(context, { project: context.project, cli: 'claude' });
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } })).status, 200);
    const made = await api(context, '/project-leads', { method: 'POST', body: { machine: 'hub', path: context.project } });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const id = made.body.thread;
    const base = `${context.server.url}/api/threads/${id}`;
    const headers = { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' };
    const response = await fetch(`${base}/uploads?name=early.txt`, { method: 'POST', headers, body: 'early' });
    assert.equal(response.status, 201, await response.clone().text());
    const entry = await response.json();
    assert.equal(entry.name, 'early.txt'); assert.equal(entry.file, path.basename(entry.path)); assert.ok(entry.ref);
    assert.equal(await fs.readFile(entry.path, 'utf8'), 'early');
    const unsafeName = '../sub/\x00\nMy Report (1).txt';
    const safeResponse = await fetch(`${base}/uploads?name=${encodeURIComponent(unsafeName)}`, { method: 'POST', headers, body: 'report' });
    assert.equal(safeResponse.status, 201, await safeResponse.clone().text());
    const safeEntry = await safeResponse.json();
    assert.equal(safeEntry.name, 'My Report (1).txt');
    assert.equal(safeEntry.file, path.basename(safeEntry.path));
    assert.match(safeEntry.file, /^2-.*Report/);
    assert.equal(await fs.readFile(safeEntry.path, 'utf8'), 'report');
    const dotResponse = await fetch(`${base}/uploads?name=${encodeURIComponent('..')}`, { method: 'POST', headers, body: 'dot' });
    assert.equal(dotResponse.status, 201, await dotResponse.clone().text());
    const dotEntry = await dotResponse.json();
    assert.equal(dotEntry.name, 'file');
    assert.equal(dotEntry.file, path.basename(dotEntry.path));
    assert.equal(dotEntry.file, '3-file');
    const ctrlDotResponse = await fetch(`${base}/uploads?name=${encodeURIComponent('../\x00.')}`, { method: 'POST', headers, body: 'ctrldot' });
    assert.equal(ctrlDotResponse.status, 201, await ctrlDotResponse.clone().text());
    const ctrlDotEntry = await ctrlDotResponse.json();
    assert.equal(ctrlDotEntry.name, ctrlDotEntry.file.replace(/^[0-9]+-/, ''));
    assert.doesNotMatch(ctrlDotEntry.name, /[\\/\x00-\x1f\x7f-\x9f]/);
    const record = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${id}.json`), 'utf8'));
    assert.deepEqual(record.sessions, []);
    assert.deepEqual(record._project_lead_uploads[entry.ref], entry);
    assert.deepEqual(record._project_lead_uploads[safeEntry.ref], safeEntry);
    assert.deepEqual(record._project_lead_uploads[dotEntry.ref], dotEntry);
    assert.deepEqual(record._project_lead_uploads[ctrlDotEntry.ref], ctrlDotEntry);
  } finally { await context.close(); }
});

for (const delivered of [false, true]) test(`confirmed archive retains ${delivered ? 'delivered' : 'queued'} structured handoff bytes`, { timeout: 90000 }, async () => {
  const { machinePost } = require('./helpers/app.js');
  const archive = require('../app/archive-confirmed.js');
  const context = await setupRealMachine();
  const post = (route, body) => api(context, route, { method: 'POST', body });
  const edit = async (id, change) => {
    const file = path.join(context.state, 'threads', `${id}.json`);
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    change(record);
    await fs.writeFile(file, JSON.stringify(record));
  };
  try {
    const target = await thread(context, { project: context.project, cli: 'claude' });
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } })).status, 200);
    const source = await post('/project-leads', { machine: 'hub', path: context.project });
    assert.equal(source.status, 200);
    const sourceId = source.body.thread;
    const base = `${context.server.url}/api/threads/${sourceId}`;
    const upload = await fetch(`${base}/uploads?name=proof.txt`, { method: 'POST', headers: { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'application/octet-stream' }, body: 'custody bytes' });
    assert.equal(upload.status, 201);
    const file = await upload.json();
    const accepted = await post(`/threads/${sourceId}/messages`, { text: 'source', attachment_refs: [file.ref] });
    assert.equal(accepted.status, 202);
    let sourceLead;
    await edit(sourceId, rec => {
      const lead = rec.sessions.find(s => s.role === 'lead');
      lead.live = true; lead.status = 'running'; sourceLead = lead.name;
      rec.sent = [{ to: lead.name, source: 'user', at: new Date().toISOString(), queue_id: accepted.body.id, submit_id: 'source-receipt', text: 'source', raw_text: 'source', attachments: [file] }];
    });
    await edit(target.id, rec => { const lead = rec.sessions.find(s => s.role === 'lead'); lead.live = true; lead.ready = false; lead.turn_ended = false; });
    const body = '[wc:project-lead] literal\n\n[attached: /fake/not-a-file]';
    const handoff = await machinePost(context, '/machine/project-lead', { action: 'message', calling_session: sourceLead, thread: target.id, text: body, attachment_refs: [file.ref], operation_key: 'archive-custody-key' });
    assert.equal(handoff.status, 200, JSON.stringify(handoff.body));
    const before = await api(context, `/threads/${target.id}/chat`);
    const queued = before.body.thread.sessions.flatMap(s => s.queue || [])[0];
    assert.equal(queued.text, body);
    assert.equal(queued.by, 'project-lead');
    const targetFile = queued.attachments[0].file;
    const auth = await fetch(`${context.server.url}/?token=${encodeURIComponent(context.server.token)}`, { redirect: 'manual' });
    const cookie = auth.headers.get('set-cookie').split(';', 1)[0];
    const url = `${context.server.url}/api/threads/${target.id}/files/${encodeURIComponent(targetFile)}`;
    const checkBytes = async () => { const res = await fetch(url, { headers: { cookie } }); assert.equal(res.status, 200); assert.equal(await res.text(), 'custody bytes'); };
    await checkBytes();
    if (delivered) await edit(target.id, rec => {
      const lead = rec.sessions.find(s => s.role === 'lead');
      const entry = lead.queue[0]; lead.queue = []; if (rec.queues) rec.queues[lead.name] = [];
      rec.sent = [{ ...entry, to: lead.name, source: 'user', queue_id: entry.id, submit_id: 'target-receipt' }];
    });
    const current = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${target.id}.json`), 'utf8'));
    const result = await post(`/threads/${target.id}/archive-confirmed`, { confirmation_id: 'archive-custody-1', incarnation: archive.incarnationOf(current) });
    assert.equal(result.status, 202, JSON.stringify(result.body));
    const deadline = Date.now() + 30000;
    let after;
    do {
      await delay(100);
      after = await api(context, `/threads/${target.id}/chat`);
    } while (after.body.thread.archive_status?.phase !== 'complete' && Date.now() < deadline);
    assert.equal(after.body.thread.archive_status.phase, 'complete', JSON.stringify(after.body.thread.archive_status));
    await checkBytes();
    assert.ok(after.body.thread.archive_available_files.includes(targetFile));
    if (!delivered) {
      const item = after.body.thread.archived_queue[0];
      assert.equal(item.text, body); assert.equal(item.by, 'project-lead');
      assert.deepEqual(item.attachments, [{ file: targetFile, name: 'proof.txt' }]);
      assert.doesNotMatch(JSON.stringify(item), /"ref"|"path"/);
    }
  } finally { await context.close(); }
});
