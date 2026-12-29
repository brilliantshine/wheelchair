'use strict';

const { test, expect } = require('@playwright/test');
const path = require('node:path');

test.beforeEach(async ({ page }) => {
  await page.route('https://draft.test/', route => route.fulfill({ body: '<!doctype html>', contentType: 'text/html' }));
  await page.goto('https://draft.test/');
  await page.addScriptTag({ path: path.join(__dirname, '../pages/credential-guard.js') });
  await page.addScriptTag({ path: path.join(__dirname, '../pages/project-lead-draft.js') });
});
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

test('migrates plain and valid paused drafts once without storing credentials', async ({ page }) => {
  const out = await page.evaluate(async () => {
    localStorage.setItem('wc-draft:thread:plain', 'hello');
    localStorage.setItem('wc-draft:thread:paused', 'base\n\nlive');
    localStorage.setItem('wc-draft-paused:thread:paused', JSON.stringify({ base: 'base', live: 'live' }));
    const plain = WCProjectLeadDraft.open('plain'), paused = WCProjectLeadDraft.open('paused');
    const a = await plain.read(), b = await paused.read();
    await plain.edit('hello', '');
    const after = await plain.read();
    const secret = 'sk-proj-' + 'AbCdEf1234567890AbCdEf123456';
    await plain.edit('', 'note ' + secret);
    const scrubbed = await plain.read();
    await plain.close(); await paused.close();
    return { a, b, after, scrubbed, secret };
  });
  expect(out.a.text).toBe('hello');
  expect(out.b.text).toBe('live');
  expect(out.b.paused).toEqual({ base: 'base', live: 'live' });
  expect(out.after.text).toBe('');
  expect(JSON.stringify(out.scrubbed)).not.toContain(out.secret);
  expect(out.scrubbed.paused.base).toContain('note');
});

test('stale edits preserve alternatives and stale sends cannot proceed', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const a = WCProjectLeadDraft.open('thread'), b = WCProjectLeadDraft.open('thread');
    await a.read(); await b.read();
    await a.edit('', 'newer');
    const conflict = await b.edit('', 'older edit');
    const blocked = await a.startSend('newer', []);
    await a.reconcile('newer and older', { expected: conflict });
    await a.add({ id: 'one', file: new File(['x'], 'x.txt') });
    const stale = await b.startSend('newer and older', []);
    const valid = await a.startSend('newer and older', ['one']);
    await a.close(); await b.close();
    return { conflict, blocked, stale, valid };
  });
  expect(out.conflict.text).toBe('newer');
  expect(out.conflict.conflicts).toEqual(['older edit']);
  expect(out.blocked.accepted).toBe(false);
  expect(out.stale.accepted).toBe(false);
  expect(out.valid.accepted).toBe(true);
});

test('send preserves concurrent edits, recovery, and removed file identity', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const a = WCProjectLeadDraft.open('thread'), b = WCProjectLeadDraft.open('thread');
    await a.edit('', 'sent');
    await a.add({ id: 'first', file: new File(['1'], '1.txt') });
    await a.add({ id: 'second', file: new File(['2'], '2.txt') });
    let capture = await a.startSend('sent', ['first', 'second']);
    await b.remove('first');
    capture = (await a.replaceUploaded(capture, 'first', { token: 'gone' })).capture;
    capture = (await a.replaceUploaded(capture, 'second', { token: 'uploaded' })).capture;
    await b.edit('sent', 'new text');
    await b.pending('recovery');
    await b.restore('recovery', 'recovered', [{ id: 'recovered-file', ref: { token: 'r' } }]);
    const done = await a.finishSend(capture);
    const duplicate = await b.restore('recovery', 'recovered', [{ id: 'recovered-file', ref: { token: 'r' } }]);
    await b.acknowledge('recovery');
    const acked = await a.read();
    await a.close(); await b.close();
    return { done, duplicate, acked };
  });
  expect(out.done.text).toBe('new text\n\nrecovered');
  expect(out.done.entries.map(e => e.id)).toEqual(['recovered-file']);
  expect(out.duplicate.text).toBe(out.done.text);
  expect(out.duplicate.entries).toHaveLength(1);
  expect(out.acked.restored.recovery.ack).toBe(true);
});


test('merges disjoint edits and notifies another tab after committed writes', async ({ page, context }) => {
  const other = await context.newPage();
  await other.route('https://draft.test/', route => route.fulfill({ body: '<!doctype html>', contentType: 'text/html' }));
  await other.goto('https://draft.test/');
  await other.addScriptTag({ path: path.join(__dirname, '../pages/credential-guard.js') });
  await other.addScriptTag({ path: path.join(__dirname, '../pages/project-lead-draft.js') });
  await other.evaluate(async () => {
    window.store = WCProjectLeadDraft.open('shared');
    window.signals = [];
    window.store.subscribe(rev => window.signals.push(rev));
    await window.store.read();
  });
  await page.evaluate(async () => {
    window.store = WCProjectLeadDraft.open('shared');
    await window.store.edit('', 'abcd');
  });
  await expect.poll(() => other.evaluate(() => window.signals.length)).toBeGreaterThan(0);
  const result = await other.evaluate(async () => {
    await window.store.edit('abcd', 'Abcd');
    return window.store.edit('abcd', 'abcD');
  });
  expect(result.text).toBe('AbcD');
  expect(result.conflicts).toEqual([]);
  await page.evaluate(() => window.store.close());
  await other.evaluate(() => window.store.close());
  await other.close();
});

test('finishSend checks textVersion across round-trip edits and allows metadata-only sends', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const a = WCProjectLeadDraft.open('ver'), b = WCProjectLeadDraft.open('ver');
    await a.edit('', 'hello');
    await a.pending('meta-1');
    const capture = await a.startSend('hello', []);
    await b.edit('hello', 'intermediate');
    await b.edit('intermediate', 'hello');
    const afterRoundTrip = await a.finishSend(capture);
    await a.pending('meta-2');
    const identCapture = await a.startSend('hello', []);
    await a.abandon('meta-1');
    const afterClean = await a.finishSend(identCapture);
    await a.close(); await b.close();
    return { captureAccepted: capture.accepted, afterRoundTrip, identAccepted: identCapture.accepted, afterClean };
  });
  expect(out.captureAccepted).toBe(true);
  expect(out.afterRoundTrip.text).toBe('hello');
  expect(out.identAccepted).toBe(true);
  expect(out.afterClean.text).toBe('');
});

test('stale credential edit preserves latest safe text and scrubbed pause without raw secret', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const a = WCProjectLeadDraft.open('cred'), b = WCProjectLeadDraft.open('cred');
    await a.read(); await b.read();
    await a.edit('', 'newer safe');
    const secret = 'sk-proj-' + 'AbCdEf1234567890AbCdEf123456';
    const paused = await b.edit('', 'stale note ' + secret);
    const blocked = await a.startSend('newer safe', []);
    await a.close(); await b.close();
    return { paused, blocked, secret };
  });
  expect(out.paused.text).toBe('newer safe');
  expect(out.paused.paused).toEqual({ base: 'stale note [credential removed]', live: 'newer safe' });
  expect(JSON.stringify(out.paused)).not.toContain(out.secret);
  expect(out.blocked.accepted).toBe(false);
});

test('replaceUploaded updates in-flight capture when entry removed or updated elsewhere while preserving newer persisted version', async ({ page }) => {
  const out = await page.evaluate(async () => {
    const a = WCProjectLeadDraft.open('race'), b = WCProjectLeadDraft.open('race');
    await a.edit('', 'msg');
    await a.add({ id: 'first', file: new File(['1'], '1.txt') });
    await a.add({ id: 'second', file: new File(['2'], '2.txt') });
    let capture = await a.startSend('msg', ['first', 'second']);

    // Other view removes 'first' and advances 'second' to version 2 via its own capture/upload.
    await b.remove('first');
    const bCapture = await b.startSend('msg', ['second']);
    await b.replaceUploaded(bCapture, 'second', { ref: 'other-ref-2', file: '20-2.txt', name: '2.txt' });

    // Original view finishes uploading both files: capture must retain both verified refs,
    // without reinserting 'first' or clobbering 'second's newer version.
    const r1 = await a.replaceUploaded(capture, 'first', { ref: 'ref-1', file: '1-1.txt', name: '1.txt' });
    capture = r1.capture;
    const r2 = await a.replaceUploaded(capture, 'second', { ref: 'ref-2', file: '2-2.txt', name: '2.txt' });
    capture = r2.capture;

    const beforeFinish = await a.read();
    const afterFinish = await a.finishSend(capture);
    await a.close(); await b.close();
    return { capture, beforeFinish, afterFinish };
  });
  expect(out.capture.entries.map(e => ({ id: e.id, ref: e.ref?.ref }))).toEqual([
    { id: 'first', ref: 'ref-1' },
    { id: 'second', ref: 'ref-2' },
  ]);
  expect(out.beforeFinish.entries.map(e => ({ id: e.id, ref: e.ref?.ref, version: e.version }))).toEqual([
    { id: 'second', ref: 'other-ref-2', version: 2 },
  ]);
  expect(out.afterFinish.entries.map(e => ({ id: e.id, ref: e.ref?.ref, version: e.version }))).toEqual([
    { id: 'second', ref: 'other-ref-2', version: 2 },
  ]);
});

test('stale resolution preserves recovery and metadata-only changes do not block a new choice', async ({ page, context }) => {
  const other = await context.newPage();
  await other.route('https://draft.test/', route => route.fulfill({ body: '<!doctype html>', contentType: 'text/html' }));
  await other.goto('https://draft.test/');
  for (const script of ['credential-guard.js', 'project-lead-draft.js']) await other.addScriptTag({ path: path.join(__dirname, '../pages', script) });
  await page.evaluate(async () => {
    window.store = WCProjectLeadDraft.open('resolution');
    await window.store.edit('', 'current');
    window.visible = await window.store.edit('', 'alternative');
  });
  await other.evaluate(async () => {
    window.store = WCProjectLeadDraft.open('resolution');
    await window.store.pending('recovery');
    await window.store.restore('recovery', 'recovered body', [{ id: 'file', file: new File(['x'], 'recovered.txt') }]);
  });
  const stale = await page.evaluate(() => window.store.reconcile('alternative', { expected: window.visible }));
  expect(stale.text).toBe('current\n\nrecovered body');
  expect(stale.conflicts).toEqual(['alternative']);
  expect(stale.entries.map(e => e.id)).toEqual(['file']);
  expect(stale.restored.recovery).toEqual({ ack: false });
  await other.evaluate(() => window.store.acknowledge('recovery'));
  const resolved = await page.evaluate(expected => window.store.reconcile(expected.text + '\n\n' + expected.conflicts[0], { expected }), stale);
  expect(resolved.text).toBe('current\n\nrecovered body\n\nalternative');
  expect(resolved.conflicts).toEqual([]);
  expect(resolved.entries.map(e => e.id)).toEqual(['file']);
  expect(resolved.restored.recovery).toEqual({ ack: true });
  await page.evaluate(() => window.store.close());
  await other.evaluate(() => window.store.close());
  await other.close();
});
