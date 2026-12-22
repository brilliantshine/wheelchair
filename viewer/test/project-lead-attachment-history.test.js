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
const sessionBriefs = require('../app/session-briefs.js');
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
        submit_id: 'sub-1',
        source: 'user',
        at: '2026-12-13T01:00:00.000Z',
        raw_text: 'first upload to lead 1',
        visible_text: 'first upload to lead 1\n\n[attached: /stale/wrong/path.txt]',
        text: 'first upload to lead 1\n\n[attached: /stale/wrong/path.txt]\n\n[wc:style]\nThis replaces any earlier writing style.\nConcise.',
        account: 'acct-1',
        style_version: 2,
        transcript_record: { uuid: 'uuid-msg-1' },
        receipt_binding: { pane_generation: 1, session_instance: 'inst-1' },
        attachments: [{ ref: ref1, file: '1700-first.txt', name: 'first.txt', path: '/stale/wrong/path.txt' }],
      },
      {
        to: 'wc-pl-1-lead-2',
        queue_id: 'msg-2',
        submit_id: 'sub-2',
        source: 'user',
        at: '2026-12-13T02:00:00.000Z',
        raw_text: 'second upload to lead 2',
        text: 'second upload to lead 2\n\n[attached: /stale/wrong/1701-second.md]',
        transcript_record: { uuid: 'uuid-msg-2' },
        attachments: [{ ref: ref2, file: '1701-second.md', name: 'second.md', path: '/stale/wrong/1701-second.md' }],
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
    const raw = `spilled body ${i}`;
    spilled.push({
      to: 'wc-pl-spill-lead-1',
      queue_id: `spill-${String(i).padStart(2, '0')}`,
      submit_id: `sub-spill-${i}`,
      source: 'user',
      at: new Date(baseMs + i * 1000).toISOString(),
      raw_text: raw,
      visible_text: `${raw}\n\n[attached: /delivered/${1000 + i}-f.txt]`,
      text: `${raw}\n\n[attached: /delivered/${1000 + i}-f.txt]`,
      attachments: [{ ref: crypto.randomUUID(), file: `${1000 + i}-f.txt`, name: `f-${i}.txt`, path: `/delivered/${1000 + i}-f.txt` }],
    });
  }
  await hub.save(thread);
  await hub.appendSent(thread, spilled);

  for (let i = 0; i < 5; i++) {
    const raw = `inline body ${i}`;
    thread.sent.push({
      to: 'wc-pl-spill-lead-1',
      queue_id: `inline-${i}`,
      submit_id: `sub-inline-${i}`,
      source: 'user',
      at: new Date(baseMs + (60 + i) * 1000).toISOString(),
      raw_text: raw,
      text: `${raw}\n\n[attached: /delivered/${2000 + i}-g.txt]`,
      attachments: [{ ref: crypto.randomUUID(), file: `${2000 + i}-g.txt`, name: `g-${i}.txt`, path: `/delivered/${2000 + i}-g.txt` }],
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
        submit_id: 'sub-mixed',
        source: 'user',
        at: '2026-12-13T01:10:00.000Z',
        raw_text: 'one present and one missing',
        visible_text: 'one present and one missing\n\n[attached: /delivered/1900-present.txt]\n[attached: /delivered/1901-missing.txt]',
        text: 'one present and one missing\n\n[attached: /delivered/1900-present.txt]\n[attached: /delivered/1901-missing.txt]',
        attachments: [
          { ref: refPresent, file: '1900-present.txt', name: 'present.txt', path: '/delivered/1900-present.txt' },
          { ref: refMissing, file: '1901-missing.txt', name: 'missing.txt', path: '/delivered/1901-missing.txt' },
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
        submit_id: 'sub-file-only',
        source: 'user',
        at: '2026-12-13T01:10:00.000Z',
        raw_text: '',
        visible_text: '[attached: /delivered/2000-a.txt]',
        text: '[attached: /delivered/2000-a.txt]\n\n[wc:style]\nDELIVERED_STYLE_SENTINEL',
        attachments: [{ ref: refA, file: '2000-a.txt', name: 'a.txt', path: '/delivered/2000-a.txt' }],
      },
      {
        to: 'wc-pl-dup-lead-1',
        queue_id: 'literal-trailer',
        submit_id: 'sub-literal',
        source: 'user',
        at: '2026-12-13T01:20:00.000Z',
        raw_text: literalBody,
        text: `${literalBody}\n\n[attached: /delivered/2000-a.txt]\n[attached: /delivered/2001-b.txt]\n[attached: /delivered/2000-a.txt]`,
        attachments: [
          { ref: refA, file: '2000-a.txt', name: 'a.txt', path: '/delivered/2000-a.txt' },
          { ref: refB, file: '2001-b.txt', name: 'b.txt', path: '/delivered/2001-b.txt' },
          { ref: refA, file: '2000-a.txt', name: 'a.txt', path: '/delivered/2000-a.txt' },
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
  const longBody = 'x'.repeat(20000);
  const { hub, stateDir, machine } = await setupHub(t, async ({ pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      if (mode === 'archiving') return { status: 409, body: { error: 'thread is archiving' } };
      return { status: 200, body: { files: body.files.map(file => ({ file, path: `/uploads/${file}` })) } };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const textRef = await sessionBriefs.ensureSaved(stateDir, 'pl-offload', longBody);
  const thread = makeThread({
    id: 'pl-offload',
    sent: [
      {
        to: 'wc-pl-offload-lead-1',
        queue_id: 'msg-offload',
        source: 'user',
        at: '2026-12-13T01:00:00.000Z',
        text_ref: textRef,
        text_bytes: Buffer.byteLength(longBody, 'utf8'),
        text: 'STAND_IN_SENTINEL',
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

test('mixed T5 sent fixture returns exact raw_text (empty and nonempty), legacy visible_text/text, and active accepted queue body without trailer or style leakage', async (t) => {
  const refs = Array.from({ length: 8 }, () => crypto.randomUUID());
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-t5-mix';
  const trailerSentinel = '[attached: /agent-delivered/SENTINEL_TRAILER.txt]';
  const styleSentinel = '\n\n[wc:style]\nThis replaces any earlier writing style.\nSENTINEL_STYLE_DIRECTIVE';

  const { hub, stateDir } = await setupHub(t, async ({ method, pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      return { status: 200, body: { files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })) } };
    }
    if (method === 'GET' && pathname === '/v1/lead-input/wc-pl-t5-mix-lead-1/receipts/sub-q-active') {
      return {
        status: 200,
        body: {
          protocol: 1,
          id: 'sub-q-active',
          disposition: 'accepted',
          session_instance: 'inst-mix',
          pane_generation: 3,
          account: 'acct-mix',
          turn_state: 'active',
        },
      };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const literalNonEmpty = 'keep this exact\n[attached: /fake/user-literal.txt]\n\n[wc:style]\nuser literal style';
  const offloadedBody = 'offloaded legacy body\n[attached: /fake/offloaded-literal.txt]';
  const offloadedRef = await sessionBriefs.ensureSaved(stateDir, 'pl-t5-mix', offloadedBody);

  const thread = makeThread({
    id: 'pl-t5-mix',
    sent_spilled: true,
    active_lead: 'wc-pl-t5-mix-lead-1',
    sessions: [
      {
        name: 'wc-pl-t5-mix-lead-1',
        role: 'lead',
        live: true,
        status: 'running',
        session_instance: 'inst-mix',
        pane_generation: 3,
        account: 'acct-mix',
        _lead_input_enrollment: {
          id: 'enr-mix',
          session: 'wc-pl-t5-mix-lead-1',
          session_instance: 'inst-mix',
          pane_generation: 3,
          account: 'acct-mix',
          protocol: 1,
          state: 'committed',
        },
        queue: [
          {
            id: 'q-active',
            source: 'user',
            at: '2026-12-14T01:07:00.000Z',
            text: 'active queue exact\n[attached: /fake/queue-literal.txt]',
            submit_id: 'sub-q-active',
            _lead_input: {
              protocol: 'enrolled',
              id: 'sub-q-active',
              entry_id: 'q-active',
              machine: 'hub',
              session: 'wc-pl-t5-mix-lead-1',
              session_instance: 'inst-mix',
              pane_generation: 3,
              account: 'acct-mix',
              text: `active queue exact\n[attached: /fake/queue-literal.txt]\n\n${trailerSentinel}${styleSentinel}`,
              style_version: 4,
              state: 'possible_dispatch',
            },
            attachments: [{ ref: refs[7], file: '7-queue.txt', name: 'queue.txt', path: `${resolvedRoot}/7-queue.txt` }],
          },
        ],
      },
    ],
    sent: [
      // T5 settleAcceptedEntry shape with empty raw_text
      {
        to: 'wc-pl-t5-mix-lead-1',
        text: `${trailerSentinel}${styleSentinel}`,
        visible_text: trailerSentinel,
        source: 'user',
        at: '2026-12-14T01:02:00.000Z',
        queue_id: 't5-settle-empty',
        submit_id: 'sub-t5-settle-empty',
        account: 'acct-mix',
        style_version: 4,
        transcript_record: { uuid: 'uuid-t5-empty' },
        receipt_binding: { pane_generation: 3, session_instance: 'inst-mix' },
        attachments: [{ ref: refs[2], file: '2-empty.txt', name: 'empty.txt', path: `${resolvedRoot}/2-empty.txt` }],
        raw_text: '',
      },
      // T5 recordDelivery shape with nonempty raw_text containing literal markers
      {
        to: 'wc-pl-t5-mix-lead-1',
        text: `${literalNonEmpty}\n\n${trailerSentinel}${styleSentinel}`,
        source: 'user',
        at: '2026-12-14T01:03:00.000Z',
        queue_id: 't5-record-nonempty',
        submit_id: 'sub-t5-record-nonempty',
        transcript_record: { uuid: 'uuid-t5-nonempty' },
        attachments: [{ ref: refs[3], file: '3-literal.txt', name: 'literal.txt', path: `${resolvedRoot}/3-literal.txt` }],
        raw_text: literalNonEmpty,
      },
      // T5 markSubmittedSent shape with nonempty raw_text
      {
        to: 'wc-pl-t5-mix-lead-1',
        text: `recovered raw body\n\n${trailerSentinel}${styleSentinel}`,
        source: 'user',
        queue_id: 't5-recovery-nonempty',
        submit_id: 'sub-t5-recovery',
        attachments: [{ ref: refs[4], file: '4-rec.txt', name: 'rec.txt', path: `${resolvedRoot}/4-rec.txt` }],
        raw_text: 'recovered raw body',
        at: '2026-12-14T01:04:00.000Z',
      },
      // Legacy entry without raw_text using visible_text
      {
        to: 'wc-pl-t5-mix-lead-1',
        text: `legacy visible body${styleSentinel}`,
        visible_text: 'legacy visible body',
        source: 'user',
        queue_id: 'legacy-visible',
        submit_id: 'sub-legacy-visible',
        attachments: [{ ref: refs[5], file: '5-legvis.txt', name: 'legvis.txt' }],
        at: '2026-12-14T01:05:00.000Z',
      },
      // Offloaded text_ref entry without raw_text
      {
        to: 'wc-pl-t5-mix-lead-1',
        text_ref: offloadedRef,
        text_bytes: Buffer.byteLength(offloadedBody, 'utf8'),
        text: `STAND_IN_SENTINEL ${trailerSentinel}`,
        source: 'user',
        queue_id: 'legacy-offloaded',
        submit_id: 'sub-legacy-offloaded',
        attachments: [{ ref: refs[6], file: '6-offload.txt', name: 'offload.txt' }],
        at: '2026-12-14T01:06:00.000Z',
      },
    ],
  });
  await hub.save(thread);
  await hub.appendSent(thread, [
    // Spilled T5 empty raw_text
    {
      to: 'wc-pl-t5-mix-lead-1',
      text: `${trailerSentinel}${styleSentinel}`,
      visible_text: trailerSentinel,
      source: 'user',
      at: '2026-12-14T01:00:00.000Z',
      queue_id: 'spilled-t5-empty',
      submit_id: 'sub-spilled-empty',
      attachments: [{ ref: refs[0], file: '0-spilled-empty.txt', name: 'spilled-empty.txt', path: `${resolvedRoot}/0-spilled-empty.txt` }],
      raw_text: '',
    },
    // Spilled T5 nonempty raw_text
    {
      to: 'wc-pl-t5-mix-lead-1',
      text: `spilled literal [attached: /fake/s.txt]\n\n${trailerSentinel}${styleSentinel}`,
      source: 'user',
      at: '2026-12-14T01:01:00.000Z',
      queue_id: 'spilled-t5-nonempty',
      submit_id: 'sub-spilled-nonempty',
      attachments: [{ ref: refs[1], file: '1-spilled-nonempty.txt', name: 'spilled-nonempty.txt', path: `${resolvedRoot}/1-spilled-nonempty.txt` }],
      raw_text: 'spilled literal [attached: /fake/s.txt]',
    },
  ]);

  const saved = await hub.thread(thread.id);
  const page = await listAttachmentMessages(hub, saved);
  assert.deepEqual(
    page.messages.map(m => ({ id: m.id, text: m.text })),
    [
      { id: 'q-active', text: 'active queue exact\n[attached: /fake/queue-literal.txt]' },
      { id: 'legacy-offloaded', text: offloadedBody },
      { id: 'legacy-visible', text: 'legacy visible body' },
      { id: 't5-recovery-nonempty', text: 'recovered raw body' },
      { id: 't5-record-nonempty', text: literalNonEmpty },
      { id: 't5-settle-empty', text: '' },
      { id: 'spilled-t5-nonempty', text: 'spilled literal [attached: /fake/s.txt]' },
      { id: 'spilled-t5-empty', text: '' },
    ],
  );
  for (const msg of page.messages) {
    assert.doesNotMatch(msg.text, /SENTINEL_TRAILER|SENTINEL_STYLE_DIRECTIVE|STAND_IN_SENTINEL/);
  }
});

test('enrolled receipt identity requires exact id and exposed session/pane/request proof, and rejects unproven legacy ids', async (t) => {
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-proof';
  const refValid = crypto.randomUUID();
  const refNoId = crypto.randomUUID();
  const refWrongId = crypto.randomUUID();
  const refWrongInst = crypto.randomUUID();
  const refMissingInst = crypto.randomUUID();
  const refWrongPane = crypto.randomUUID();
  const refWrongEnroll = crypto.randomUUID();
  const refWrongAcct = crypto.randomUUID();
  const refTransferred = crypto.randomUUID();
  const refStaleEntryPane = crypto.randomUUID();
  const refLegacyNoId = crypto.randomUUID();
  const refLegacyWrongId = crypto.randomUUID();
  const refLegacyPinnedOk = crypto.randomUUID();

  const receiptCalls = [];
  const legacyCalls = [];

  const { hub } = await setupHub(t, async ({ method, pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      return { status: 200, body: { files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })) } };
    }
    if (method === 'GET' && pathname.startsWith('/v1/lead-input/wc-pl-proof-lead-1/receipts/')) {
      const id = decodeURIComponent(pathname.split('/').pop());
      receiptCalls.push(id);
      if (id === 'sub-valid') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-valid',
            disposition: 'accepted',
            session_instance: 'inst-current',
            pane_generation: 4,
            account: 'acct-current',
            enrollment_id: 'enr-current',
            turn_state: 'active',
          },
        };
      }
      if (id === 'sub-no-id') {
        return {
          status: 200,
          body: {
            protocol: 1,
            disposition: 'accepted',
            session_instance: 'inst-current',
            pane_generation: 4,
            account: 'acct-current',
          },
        };
      }
      if (id === 'sub-wrong-id') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-other',
            disposition: 'accepted',
            session_instance: 'inst-current',
            pane_generation: 4,
          },
        };
      }
      if (id === 'sub-wrong-inst') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-wrong-inst',
            disposition: 'accepted',
            session_instance: 'inst-old',
            pane_generation: 4,
          },
        };
      }
      if (id === 'sub-missing-inst') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-missing-inst',
            disposition: 'accepted',
            pane_generation: 4,
          },
        };
      }
      if (id === 'sub-wrong-pane') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-wrong-pane',
            disposition: 'accepted',
            session_instance: 'inst-current',
            pane_generation: 3,
          },
        };
      }
      if (id === 'sub-wrong-enroll') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-wrong-enroll',
            disposition: 'accepted',
            session_instance: 'inst-current',
            pane_generation: 4,
            enrollment_id: 'enr-other',
          },
        };
      }
      if (id === 'sub-wrong-acct') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-wrong-acct',
            disposition: 'accepted',
            session_instance: 'inst-current',
            pane_generation: 4,
            account: 'acct-other',
          },
        };
      }
      if (id === 'sub-transferred') {
        return {
          status: 200,
          body: {
            protocol: 1,
            id: 'sub-transferred',
            disposition: 'accepted',
            session_instance: 'inst-current',
            pane_generation: 4,
            terminal_transferred: true,
          },
        };
      }
    }
    if (method === 'GET' && pathname.startsWith('/v1/sessions/wc-pl-proof-lead-1/submit/')) {
      const id = decodeURIComponent(pathname.split('/').pop());
      legacyCalls.push(id);
      if (id === 'sub-legacy-no-id') return { status: 200, body: { submission: { state: 'running' } } };
      if (id === 'sub-legacy-wrong-id') return { status: 200, body: { submission: { id: 'sub-other', state: 'running' } } };
      if (id === 'sub-legacy-pinned-ok') return { status: 200, body: { submission: { id: 'sub-legacy-pinned-ok', state: 'running' } } };
    }
    return { status: 404, body: { error: 'not found' } };
  });

  const makeQ = (id, submitId, ref, extraLeadInput = {}, extra = {}) => ({
    id,
    source: 'user',
    at: `2026-12-14T02:${String(extra.sec ?? 0).padStart(2, '0')}:00.000Z`,
    text: `body ${id}`,
    submit_id: submitId,
    _lead_input: {
      protocol: 'enrolled',
      id: submitId,
      entry_id: id,
      machine: 'hub',
      session: 'wc-pl-proof-lead-1',
      session_instance: 'inst-current',
      pane_generation: 4,
      account: 'acct-current',
      state: 'possible_dispatch',
      ...extraLeadInput,
    },
    attachments: [{ ref, file: `${id}.txt`, name: `${id}.txt` }],
  });

  const thread = makeThread({
    id: 'pl-proof',
    active_lead: 'wc-pl-proof-lead-1',
    sessions: [
      {
        name: 'wc-pl-proof-lead-1',
        role: 'lead',
        live: true,
        status: 'running',
        session_instance: 'inst-current',
        pane_generation: 4,
        account: 'acct-current',
        _lead_input_enrollment: {
          id: 'enr-current',
          session: 'wc-pl-proof-lead-1',
          session_instance: 'inst-current',
          pane_generation: 4,
          account: 'acct-current',
          protocol: 1,
          state: 'committed',
        },
        queue: [
          makeQ('q-valid', 'sub-valid', refValid, {}, { sec: 1 }),
          makeQ('q-no-id', 'sub-no-id', refNoId, {}, { sec: 2 }),
          makeQ('q-wrong-id', 'sub-wrong-id', refWrongId, {}, { sec: 3 }),
          makeQ('q-wrong-inst', 'sub-wrong-inst', refWrongInst, {}, { sec: 4 }),
          makeQ('q-missing-inst', 'sub-missing-inst', refMissingInst, {}, { sec: 5 }),
          makeQ('q-wrong-pane', 'sub-wrong-pane', refWrongPane, {}, { sec: 6 }),
          makeQ('q-wrong-enroll', 'sub-wrong-enroll', refWrongEnroll, {}, { sec: 7 }),
          makeQ('q-wrong-acct', 'sub-wrong-acct', refWrongAcct, {}, { sec: 8 }),
          makeQ('q-transferred', 'sub-transferred', refTransferred, {}, { sec: 9 }),
          makeQ('q-stale-pane', 'sub-valid', refStaleEntryPane, { pane_generation: 3 }, { sec: 10 }),
          makeQ('q-legacy-no-id', 'sub-legacy-no-id', refLegacyNoId, { protocol: 'legacy' }, { sec: 11 }),
          makeQ('q-legacy-wrong-id', 'sub-legacy-wrong-id', refLegacyWrongId, { protocol: 'legacy' }, { sec: 12 }),
          makeQ('q-legacy-pinned-ok', 'sub-legacy-pinned-ok', refLegacyPinnedOk, { protocol: 'legacy' }, { sec: 13 }),
        ],
      },
    ],
    sent: [],
  });
  await hub.save(thread);
  const saved = await hub.thread(thread.id);

  const page = await listAttachmentMessages(hub, saved);
  assert.deepEqual(page.messages.map(m => m.id), ['q-legacy-pinned-ok', 'q-valid']);
  assert.ok(legacyCalls.includes('sub-legacy-pinned-ok'));
  assert.ok(!receiptCalls.includes('sub-legacy-pinned-ok'));

  const okRefs = await resolveSentAttachmentRefs(hub, saved, [refValid, refLegacyPinnedOk]);
  assert.equal(okRefs.length, 2);

  for (const badRef of [
    refNoId,
    refWrongId,
    refWrongInst,
    refMissingInst,
    refWrongPane,
    refWrongEnroll,
    refWrongAcct,
    refTransferred,
    refStaleEntryPane,
    refLegacyNoId,
    refLegacyWrongId,
  ]) {
    await assert.rejects(
      () => resolveSentAttachmentRefs(hub, saved, [badRef]),
      err => err.status === 400 && /not found/.test(err.message),
    );
  }
});

test('keeps attachment order, limits fallback to 404/422 with bounded concurrency, and avoids redundant fallback on single-file or 5xx/409', async (t) => {
  const resolvedRoot = '/var/lib/wheelchair/uploads/pl-fallback';
  let mode = 'mixed';
  let inFlight = 0;
  let maxInFlight = 0;
  const resolveBatches = [];

  const { hub } = await setupHub(t, async ({ pathname, body }) => {
    if (pathname === '/v1/uploads/resolve') {
      resolveBatches.push(body.files.slice());
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      try {
        await new Promise(resolve => setTimeout(resolve, 10));
        if (mode === 'server_error') {
          return { status: 503, body: { error: 'machine overloaded' } };
        }
        if (mode === 'archiving') {
          return { status: 409, body: { error: 'thread is archiving' } };
        }
        if (mode === 'single_missing') {
          return { status: 404, body: { error: `upload not found: ${body.files[0]}` } };
        }
        if (mode === 'abort_on_fallback_409') {
          if (body.files.length > 1) return { status: 404, body: { error: 'upload not found: missing.txt' } };
          if (body.files[0] === 'missing.txt') return { status: 409, body: { error: 'thread is archiving' } };
        }
        if (body.files.includes('missing.txt')) {
          return { status: 404, body: { error: 'upload not found: missing.txt' } };
        }
        if (body.files.includes('unsafe.txt')) {
          return { status: 422, body: { error: 'unsafe upload: unsafe.txt' } };
        }
        return {
          status: 200,
          body: { files: body.files.map(file => ({ file, path: `${resolvedRoot}/${file}` })) },
        };
      } finally {
        inFlight -= 1;
      }
    }
    return { status: 404, body: { error: 'not found' } };
  });

  // 1. Mixed attachment order + bounded concurrency on 404/422 fallback (20 unique files > concurrency 8)
  const extraFiles = Array.from({ length: 16 }, (_, i) => ({
    ref: crypto.randomUUID(),
    file: `extra-${String(i).padStart(2, '0')}.txt`,
    name: `extra-${i}.txt`,
  }));
  const refP1 = crypto.randomUUID();
  const refMissing = crypto.randomUUID();
  const refUnsafe = crypto.randomUUID();
  const refP2 = crypto.randomUUID();

  const thread = makeThread({
    id: 'pl-fallback',
    sent: [
      {
        to: 'wc-pl-fallback-lead-1',
        queue_id: 'msg-order',
        submit_id: 'sub-order',
        source: 'user',
        at: '2026-12-14T03:00:00.000Z',
        raw_text: 'ordered mixed files',
        text: 'ordered mixed files\n\n[attached: /delivered/p1.txt]',
        attachments: [
          { ref: refP1, file: 'p1.txt', name: 'p1.txt' },
          { ref: refMissing, file: 'missing.txt', name: 'missing.txt' },
          { ref: refUnsafe, file: 'unsafe.txt', name: 'unsafe.txt' },
          { ref: refP2, file: 'p2.txt', name: 'p2.txt' },
          ...extraFiles,
        ],
      },
    ],
  });
  await hub.save(thread);
  const saved = await hub.thread(thread.id);

  const page = await listAttachmentMessages(hub, saved);
  assert.equal(page.messages.length, 1);
  assert.deepEqual(page.messages[0].attachments.slice(0, 4), [
    { ref: refP1, file: 'p1.txt', name: 'p1.txt', path: `${resolvedRoot}/p1.txt` },
    { ref: refMissing, file: 'missing.txt', name: 'missing.txt', path: null, error: 'upload not found: missing.txt' },
    { ref: refUnsafe, file: 'unsafe.txt', name: 'unsafe.txt', path: null, error: 'unsafe upload: unsafe.txt' },
    { ref: refP2, file: 'p2.txt', name: 'p2.txt', path: `${resolvedRoot}/p2.txt` },
  ]);
  assert.equal(page.messages[0].attachments.length, 20);
  assert.equal(resolveBatches[0].length, 20);
  assert.equal(resolveBatches.length, 21);
  assert.ok(maxInFlight >= 2 && maxInFlight <= 8, `expected bounded concurrency <= 8, got ${maxInFlight}`);

  // 2. Batch 503 does not trigger per-file fallback
  resolveBatches.length = 0;
  mode = 'server_error';
  const err503Page = await listAttachmentMessages(hub, saved);
  assert.equal(resolveBatches.length, 1);
  assert.equal(err503Page.messages[0].attachments[0].path, null);
  assert.equal(err503Page.messages[0].attachments[0].error, 'machine overloaded');

  // 3. Batch 409 does not trigger per-file fallback
  resolveBatches.length = 0;
  mode = 'archiving';
  const err409Page = await listAttachmentMessages(hub, saved);
  assert.equal(resolveBatches.length, 1);
  assert.equal(err409Page.messages[0].attachments[0].path, null);
  assert.equal(err409Page.messages[0].attachments[0].error, 'thread is archiving');

  // 4. Single-file 404 makes only 1 call (no redundant single-file fallback)
  const singleThread = makeThread({
    id: 'pl-single-404',
    sent: [
      {
        to: 'wc-pl-single-404-lead-1',
        queue_id: 'msg-single',
        submit_id: 'sub-single',
        source: 'user',
        at: '2026-12-14T03:01:00.000Z',
        raw_text: '',
        text: '[attached: /delivered/only-missing.txt]',
        attachments: [{ ref: crypto.randomUUID(), file: 'only-missing.txt', name: 'only-missing.txt' }],
      },
    ],
  });
  await hub.save(singleThread);
  resolveBatches.length = 0;
  mode = 'single_missing';
  const singlePage = await listAttachmentMessages(hub, await hub.thread(singleThread.id));
  assert.equal(resolveBatches.length, 1);
  assert.deepEqual(singlePage.messages[0].attachments, [
    {
      ref: singleThread.sent[0].attachments[0].ref,
      file: 'only-missing.txt',
      name: 'only-missing.txt',
      path: null,
      error: 'upload not found: only-missing.txt',
    },
  ]);

  // 5. Early abort during per-file fallback stops queueing remaining files on 409
  resolveBatches.length = 0;
  mode = 'abort_on_fallback_409';
  const abortPage = await listAttachmentMessages(hub, saved);
  assert.ok(resolveBatches.length < 21, `expected early abort before all 20 fallback calls, got ${resolveBatches.length}`);
  assert.equal(abortPage.messages[0].attachments[1].path, null);
  assert.equal(abortPage.messages[0].attachments[1].error, 'thread is archiving');
});

test('wc.js project-lead attachment CLI commands retry transient 503 and validate flags', async (t) => {
  const { spawn } = require('node:child_process');
  const { closeHttpServer } = require('../../test-support/http-teardown.js');
  const cli = path.resolve(__dirname, '../app/wc.js');
  const tmp = await makeDir('wc-t8-cli-');
  const f = path.join(tmp, 'text');
  await fs.writeFile(f, 'hello');
  const requests = [];
  let retryOnce = false;
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => {
      requests.push([req.url, JSON.parse(b)]);
      if (retryOnce) { retryOnce = false; res.statusCode = 503; }
      res.end('{"ok":true}');
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => closeHttpServer(server));
  const env = { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'test', WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}` };
  const run = (args) => new Promise((resolve, reject) => {
    let out = '';
    const p = spawn(process.execPath, [cli, ...args], { env });
    p.stdout.on('data', x => { out += x; });
    p.on('error', reject);
    p.on('close', () => resolve(JSON.parse(out)));
  });

  retryOnce = true;
  await run(['project-lead', 'attachments']);
  assert.deepEqual(requests.shift(), ['/project-lead', { action: 'attachments' }]);
  assert.deepEqual(requests.pop(), ['/project-lead', { action: 'attachments' }]);

  await run(['project-lead', 'handoffs', '--cursor', 'next']);
  assert.deepEqual(requests.pop(), ['/project-lead', { action: 'handoffs', cursor: 'next' }]);

  await run(['project-lead', 'message', 't', '--text-file', f, '--operation-key', 'key', '--attachment-ref', 'a', '--attachment-ref', 'b']);
  assert.deepEqual(requests.pop(), ['/project-lead', { action: 'message', thread: 't', text: 'hello', operation_key: 'key', attachment_refs: ['a', 'b'] }]);

  for (const group of ['project-lead', 'assistant']) {
    await run([group, 'message', 't', '--text-file', f]);
    assert.deepEqual(requests.pop(), [`/${group}`, { action: 'message', thread: 't', text: 'hello' }]);
  }

  for (const args of [
    ['project-lead', 'attachments', '--cursor'],
    ['project-lead', 'handoffs', '--cursor', '--bad'],
    ['project-lead', 'message', 't', '--text-file', f, '--operation-key', 'k', '--attachment-ref'],
    ['project-lead', 'message', 't', '--text-file', f, '--attachment-ref', 'a'],
    ['project-lead', 'message', 't', '--text-file', f, '--operation-key', 'k', '--attachment-ref', 'a', '--wat', 'x'],
  ]) {
    const r = await run(args);
    assert.equal(r.ok, false);
    assert.equal(requests.length, 0);
  }
});

test('the personal assistant rejects project-lead attachment history commands', () => {
  const { assistantRequest } = require('../app/wc.js');
  for (const action of ['attachments', 'handoffs']) {
    assert.throws(() => assistantRequest(action, []), /unsupported assistant action/);
  }
});
