'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const {
  listAttachmentMessages,
  resolveSentAttachmentRefs,
} = require('../app/project-lead-attachment-history.js');

async function startMockMachine(handler) {
  const secret = crypto.randomBytes(16).toString('hex');
  const calls = [];
  const server = http.createServer(async (req, res) => {
    if (req.headers['x-wheelchair-machine-secret'] !== secret) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const url = new URL(req.url, 'http://127.0.0.1');
    calls.push({ method: req.method, path: url.pathname, body });
    try {
      const result = await handler({ method: req.method, pathname: url.pathname, body });
      res.writeHead(result.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(result.body ?? {}));
    } catch (error) {
      res.writeHead(error.status ?? 500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: error.message }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    secret,
    calls,
    stop: () => new Promise(resolve => server.close(resolve)),
  };
}

async function setupHub(t, handler) {
  const stateDir = await makeDir('pl-att-hist-');
  const machine = await startMockMachine(handler);
  t.after(() => machine.stop());
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const hub = new Hub({ stateDir });
  t.after(() => hub.close());
  return { hub, stateDir, machine };
}

function makeThread(overrides = {}) {
  return {
    ...emptyThread({ machine: 'hub', project: '/tmp/project' }),
    project_lead: true,
    ...overrides,
  };
}

test('listAttachmentMessages and resolveSentAttachmentRefs cover replacement across same thread and exclude unreconciled ended queues', async (t) => {
  const ref1 = crypto.randomUUID();
  const ref2 = crypto.randomUUID();
  const refEndedQueue = crypto.randomUUID();
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-1';

  const { hub, machine } = await setupHub(t, async ({ pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      return {
        status: 200,
        body: {
          files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })),
        },
      };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const thread = makeThread({
    id: 'pl-1',
    active_lead: 'wc-pl-1-lead-2',
    sessions: [
      {
        name: 'wc-pl-1-lead-1',
        role: 'lead',
        live: false,
        status: 'stopped',
        queue: [
          {
            id: 'ended-q-1',
            source: 'user',
            at: '2026-12-13T01:30:00.000Z',
            text: 'never delivered to lead 1',
            submit_id: 'sub-ended',
            attachments: [{ ref: refEndedQueue, file: '1700-ended.txt', name: 'ended.txt' }],
          },
        ],
      },
      {
        name: 'wc-pl-1-lead-2',
        role: 'lead',
        live: true,
        status: 'running',
        queue: [],
      },
    ],
    sent: [
      {
        to: 'wc-pl-1-lead-1',
        queue_id: 'msg-1',
        source: 'user',
        at: '2026-12-13T01:00:00.000Z',
        text: 'first upload to lead 1',
        attachments: [{ ref: ref1, file: '1700-first.txt', name: 'first.txt', path: '/stale/wrong/path.txt' }],
      },
      {
        to: 'wc-pl-1-lead-2',
        queue_id: 'msg-2',
        source: 'user',
        at: '2026-12-13T02:00:00.000Z',
        text: 'second upload to lead 2',
        attachments: [{ ref: ref2, file: '1701-second.md', name: 'second.md' }],
      },
    ],
  });
  await hub.save(thread);

  const page = await listAttachmentMessages(hub, await hub.thread(thread.id));
  assert.equal(page.next_cursor, null);
  assert.deepEqual(page.messages, [
    {
      id: 'msg-2',
      text: 'second upload to lead 2',
      attachments: [{ ref: ref2, file: '1701-second.md', name: 'second.md', path: `${resolvedRoot}/1701-second.md` }],
    },
    {
      id: 'msg-1',
      text: 'first upload to lead 1',
      attachments: [{ ref: ref1, file: '1700-first.txt', name: 'first.txt', path: `${resolvedRoot}/1700-first.txt` }],
    },
  ]);

  const resolved = await resolveSentAttachmentRefs(hub, await hub.thread(thread.id), [ref1, ref2]);
  assert.deepEqual(resolved, [
    { ref: ref1, file: '1700-first.txt', name: 'first.txt', path: `${resolvedRoot}/1700-first.txt` },
    { ref: ref2, file: '1701-second.md', name: 'second.md', path: `${resolvedRoot}/1701-second.md` },
  ]);

  await assert.rejects(
    () => resolveSentAttachmentRefs(hub, thread, [refEndedQueue]),
    err => err.status === 400 && /not found/.test(err.message),
  );
  assert.ok(machine.calls.some(c => c.path === '/v1/uploads/resolve'));
});

test('listAttachmentMessages paginates newest-first across spilled and inline sent history and validates cursor scope', async (t) => {
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-spill';
  const { hub } = await setupHub(t, async ({ pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      return {
        status: 200,
        body: { files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })) },
      };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const thread = makeThread({ id: 'pl-spill', sent_spilled: true, sent: [] });
  const spilled = [];
  const baseMs = Date.parse('2026-12-13T00:00:00.000Z');
  for (let i = 0; i < 60; i++) {
    spilled.push({
      to: 'wc-pl-spill-lead-1',
      queue_id: `spill-${String(i).padStart(2, '0')}`,
      source: 'user',
      at: new Date(baseMs + i * 1000).toISOString(),
      text: `spilled body ${i}`,
      attachments: [{ ref: crypto.randomUUID(), file: `${1000 + i}-f.txt`, name: `f-${i}.txt` }],
    });
  }
  await hub.save(thread);
  await hub.appendSent(thread, spilled);

  for (let i = 0; i < 5; i++) {
    thread.sent.push({
      to: 'wc-pl-spill-lead-1',
      queue_id: `inline-${i}`,
      source: 'user',
      at: new Date(baseMs + (60 + i) * 1000).toISOString(),
      text: `inline body ${i}`,
      attachments: [{ ref: crypto.randomUUID(), file: `${2000 + i}-g.txt`, name: `g-${i}.txt` }],
    });
  }
  await hub.save(thread);

  const saved = await hub.thread(thread.id);
  const page1 = await listAttachmentMessages(hub, saved);
  assert.equal(page1.messages.length, 50);
  assert.equal(page1.messages[0].id, 'inline-4');
  assert.equal(page1.messages[4].id, 'inline-0');
  assert.equal(page1.messages[5].id, 'spill-59');
  assert.equal(page1.messages[49].id, 'spill-15');
  assert.ok(page1.next_cursor);

  const page2 = await listAttachmentMessages(hub, saved, page1.next_cursor);
  assert.equal(page2.messages.length, 15);
  assert.equal(page2.messages[0].id, 'spill-14');
  assert.equal(page2.messages[14].id, 'spill-00');
  assert.equal(page2.next_cursor, null);

  await assert.rejects(
    () => listAttachmentMessages(hub, saved, 'not-valid-base64-json'),
    err => err.status === 400 && /invalid cursor/.test(err.message),
  );

  const otherThread = makeThread({ id: 'pl-other' });
  await assert.rejects(
    () => listAttachmentMessages(hub, otherThread, page1.next_cursor),
    err => err.status === 400 && /invalid cursor/.test(err.message),
  );
});

test('current active lead includes exact receipt-pinned accepted entries before reconciliation and excludes waiting or unconfirmed entries', async (t) => {
  const refAccepted = crypto.randomUUID();
  const refWaitingNoId = crypto.randomUUID();
  const refQueued = crypto.randomUUID();
  const refLegacyAccepted = crypto.randomUUID();
  const refLegacyPending = crypto.randomUUID();
  const refOlderMissing = crypto.randomUUID();
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-live';

  const { hub } = await setupHub(t, async ({ method, pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      return { status: 200, body: { files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })) } };
    }
    if (method === 'GET' && pathname === '/v1/lead-input/wc-pl-live-lead-1/receipts/sub-accepted') {
      return { status: 200, body: { protocol: 1, id: 'sub-accepted', disposition: 'accepted', turn_state: 'active' } };
    }
    if (method === 'GET' && pathname === '/v1/lead-input/wc-pl-live-lead-1/receipts/sub-queued') {
      return { status: 200, body: { protocol: 1, id: 'sub-queued', disposition: 'queued' } };
    }
    if (method === 'GET' && pathname === '/v1/sessions/wc-pl-live-lead-1/submit/sub-legacy-ok') {
      return { status: 200, body: { submission: { id: 'sub-legacy-ok', state: 'running' } } };
    }
    if (method === 'GET' && pathname === '/v1/sessions/wc-pl-live-lead-1/submit/sub-legacy-pending') {
      return { status: 200, body: { submission: { id: 'sub-legacy-pending', state: 'pending' } } };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const thread = makeThread({
    id: 'pl-live',
    active_lead: 'wc-pl-live-lead-1',
    sessions: [
      {
        name: 'wc-pl-live-lead-1',
        role: 'lead',
        live: true,
        status: 'running',
        queue: [
          {
            id: 'q-accepted',
            source: 'user',
            at: '2026-12-13T03:00:00.000Z',
            text: 'current accepted turn',
            submit_id: 'sub-accepted',
            _lead_input: { protocol: 'enrolled', id: 'sub-accepted', state: 'pending' },
            attachments: [{ ref: refAccepted, file: '1800-accepted.txt', name: 'accepted.txt' }],
          },
          {
            id: 'q-legacy-ok',
            source: 'user',
            at: '2026-12-13T02:50:00.000Z',
            text: 'legacy accepted turn',
            submit_id: 'sub-legacy-ok',
            _lead_input: { protocol: 'legacy', id: 'sub-legacy-ok', state: 'pending' },
            attachments: [{ ref: refLegacyAccepted, file: '1801-legacy.txt', name: 'legacy.txt' }],
          },
          {
            id: 'q-waiting-no-submit',
            source: 'user',
            at: '2026-12-13T03:05:00.000Z',
            text: 'waiting in queue without submit_id',
            attachments: [{ ref: refWaitingNoId, file: '1802-waiting.txt', name: 'waiting.txt' }],
          },
          {
            id: 'q-queued',
            source: 'user',
            at: '2026-12-13T03:06:00.000Z',
            text: 'queued in provider, not accepted yet',
            submit_id: 'sub-queued',
            _lead_input: { protocol: 'enrolled', id: 'sub-queued', state: 'queued' },
            attachments: [{ ref: refQueued, file: '1803-queued.txt', name: 'queued.txt' }],
          },
          {
            id: 'q-legacy-pending',
            source: 'user',
            at: '2026-12-13T03:07:00.000Z',
            text: 'legacy still pending',
            submit_id: 'sub-legacy-pending',
            _lead_input: { protocol: 'legacy', id: 'sub-legacy-pending', state: 'pending' },
            attachments: [{ ref: refLegacyPending, file: '1804-legpend.txt', name: 'legpend.txt' }],
          },
          {
            id: 'q-older-missing',
            source: 'user',
            at: '2026-12-13T03:08:00.000Z',
            text: 'older machine 404 cannot confirm early',
            submit_id: 'sub-older-404',
            _lead_input: { protocol: 'enrolled', id: 'sub-older-404', state: 'pending' },
            attachments: [{ ref: refOlderMissing, file: '1805-older.txt', name: 'older.txt' }],
          },
        ],
      },
    ],
    sent: [],
  });
  await hub.save(thread);

  const saved = await hub.thread(thread.id);
  const page = await listAttachmentMessages(hub, saved);
  assert.deepEqual(page.messages.map(m => m.id), ['q-accepted', 'q-legacy-ok']);

  const resolved = await resolveSentAttachmentRefs(hub, saved, [refAccepted, refLegacyAccepted]);
  assert.equal(resolved.length, 2);
  assert.equal(resolved[0].path, `${resolvedRoot}/1800-accepted.txt`);

  for (const excludedRef of [refWaitingNoId, refQueued, refLegacyPending, refOlderMissing]) {
    await assert.rejects(
      () => resolveSentAttachmentRefs(hub, saved, [excludedRef]),
      err => err.status === 400 && /not found/.test(err.message),
    );
  }
});

test('excludes foreign, staged-only, and non-user entries; reports per-file missing storage clearly and resolver refuses missing', async (t) => {
  const refPresent = crypto.randomUUID();
  const refMissing = crypto.randomUUID();
  const refStagedOnly = crypto.randomUUID();
  const refForeign = crypto.randomUUID();
  const refNonUser = crypto.randomUUID();
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-mix';

  const { hub } = await setupHub(t, async ({ pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      if (body.files.includes('1901-missing.txt')) {
        return { status: 404, body: { error: 'upload not found: 1901-missing.txt' } };
      }
      return { status: 200, body: { files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })) } };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const foreign = makeThread({
    id: 'pl-foreign',
    sent: [
      {
        to: 'wc-pl-foreign-lead-1',
        queue_id: 'foreign-1',
        source: 'user',
        at: '2026-12-13T01:00:00.000Z',
        text: 'foreign message',
        attachments: [{ ref: refForeign, file: '1999-foreign.txt', name: 'foreign.txt' }],
      },
    ],
  });
  await hub.save(foreign);

  const thread = makeThread({
    id: 'pl-mix',
    _project_lead_uploads: {
      [refStagedOnly]: { ref: refStagedOnly, file: '1902-staged.txt', name: 'staged.txt', path: `${resolvedRoot}/1902-staged.txt` },
    },
    sent: [
      {
        to: 'wc-pl-mix-lead-1',
        queue_id: 'non-user-1',
        source: 'context',
        at: '2026-12-13T01:05:00.000Z',
        text: '[wc:context restart]',
        attachments: [{ ref: refNonUser, file: '1903-ctx.txt', name: 'ctx.txt' }],
      },
      {
        to: 'wc-pl-mix-lead-1',
        queue_id: 'msg-mixed',
        source: 'user',
        at: '2026-12-13T01:10:00.000Z',
        text: 'one present and one missing',
        attachments: [
          { ref: refPresent, file: '1900-present.txt', name: 'present.txt' },
          { ref: refMissing, file: '1901-missing.txt', name: 'missing.txt' },
        ],
      },
    ],
  });
  await hub.save(thread);

  const saved = await hub.thread(thread.id);
  const page = await listAttachmentMessages(hub, saved);
  assert.equal(page.messages.length, 1);
  assert.deepEqual(page.messages[0], {
    id: 'msg-mixed',
    text: 'one present and one missing',
    attachments: [
      { ref: refPresent, file: '1900-present.txt', name: 'present.txt', path: `${resolvedRoot}/1900-present.txt` },
      { ref: refMissing, file: '1901-missing.txt', name: 'missing.txt', path: null, error: 'upload not found: 1901-missing.txt' },
    ],
  });

  await assert.rejects(
    () => resolveSentAttachmentRefs(hub, saved, [refPresent, refMissing]),
    err => err.status === 400 && /upload not found|unavailable/.test(err.message),
  );
  await assert.rejects(
    () => resolveSentAttachmentRefs(hub, saved, [refStagedOnly]),
    err => err.status === 400 && /not found/.test(err.message),
  );
  await assert.rejects(
    () => resolveSentAttachmentRefs(hub, saved, [refForeign]),
    err => err.status === 400 && /not found/.test(err.message),
  );
  await assert.rejects(
    () => resolveSentAttachmentRefs(hub, saved, [refNonUser]),
    err => err.status === 400 && /not found/.test(err.message),
  );
});

test('preserves ordered duplicates, literal attachment trailer text, file-only empty body, and excludes legacy text-only entries', async (t) => {
  const refA = crypto.randomUUID();
  const refB = crypto.randomUUID();
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-dup';

  const { hub } = await setupHub(t, async ({ pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      return { status: 200, body: { files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })) } };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const literalBody = 'please inspect\n[attached: /tmp/not-a-real-attachment.txt]';
  const thread = makeThread({
    id: 'pl-dup',
    sent: [
      {
        to: 'wc-pl-dup-lead-1',
        queue_id: 'legacy-text-only',
        source: 'user',
        at: '2026-12-13T01:00:00.000Z',
        text: 'legacy message\n[attached: /tmp/legacy.txt]',
      },
      {
        to: 'wc-pl-dup-lead-1',
        queue_id: 'file-only',
        source: 'user',
        at: '2026-12-13T01:10:00.000Z',
        text: '',
        attachments: [{ ref: refA, file: '2000-a.txt', name: 'a.txt' }],
      },
      {
        to: 'wc-pl-dup-lead-1',
        queue_id: 'literal-trailer',
        source: 'user',
        at: '2026-12-13T01:20:00.000Z',
        text: literalBody,
        attachments: [
          { ref: refA, file: '2000-a.txt', name: 'a.txt' },
          { ref: refB, file: '2001-b.txt', name: 'b.txt' },
          { ref: refA, file: '2000-a.txt', name: 'a.txt' },
        ],
      },
    ],
  });
  await hub.save(thread);

  const saved = await hub.thread(thread.id);
  const page = await listAttachmentMessages(hub, saved);
  assert.deepEqual(page.messages.map(m => m.id), ['literal-trailer', 'file-only']);
  assert.equal(page.messages[0].text, literalBody);
  assert.deepEqual(page.messages[0].attachments, [
    { ref: refA, file: '2000-a.txt', name: 'a.txt', path: `${resolvedRoot}/2000-a.txt` },
    { ref: refB, file: '2001-b.txt', name: 'b.txt', path: `${resolvedRoot}/2001-b.txt` },
    { ref: refA, file: '2000-a.txt', name: 'a.txt', path: `${resolvedRoot}/2000-a.txt` },
  ]);
  assert.equal(page.messages[1].text, '');

  const resolved = await resolveSentAttachmentRefs(hub, saved, [refB, refA, refB]);
  assert.deepEqual(resolved, [
    { ref: refB, file: '2001-b.txt', name: 'b.txt', path: `${resolvedRoot}/2001-b.txt` },
    { ref: refA, file: '2000-a.txt', name: 'a.txt', path: `${resolvedRoot}/2000-a.txt` },
    { ref: refB, file: '2001-b.txt', name: 'b.txt', path: `${resolvedRoot}/2001-b.txt` },
  ]);
});

test('resolveSentAttachmentRefs refuses archiving (409) and unreachable machine (502), and listAttachmentMessages reads offloaded text_ref bodies', async (t) => {
  const ref = crypto.randomUUID();
  let mode = 'ok';
  const { hub, machine } = await setupHub(t, async ({ pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      if (mode === 'archiving') return { status: 409, body: { error: 'thread is archiving' } };
      return { status: 200, body: { files: body.files.map(file => ({ file, path: `/uploads/${file}` })) } };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const longBody = 'x'.repeat(20000);
  const thread = makeThread({
    id: 'pl-offload',
    sent: [
      {
        to: 'wc-pl-offload-lead-1',
        queue_id: 'msg-offload',
        source: 'user',
        at: '2026-12-13T01:00:00.000Z',
        text: longBody,
        attachments: [{ ref, file: '3000-big.txt', name: 'big.txt' }],
      },
    ],
  });
  await hub.save(thread);
  const saved = await hub.thread(thread.id);

  const page = await listAttachmentMessages(hub, saved);
  assert.equal(page.messages.length, 1);
  assert.equal(page.messages[0].text, longBody);

  mode = 'archiving';
  await assert.rejects(
    () => resolveSentAttachmentRefs(hub, saved, [ref]),
    err => err.status === 409 && /archiving/.test(err.message),
  );

  await machine.stop();
  await assert.rejects(
    () => resolveSentAttachmentRefs(hub, saved, [ref]),
    err => err.status === 502 && /reachable/.test(err.message),
  );
});
