'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const handoff = require('../lib/handoff-file');
const { makeTemp } = require('../../test-support/run-dir');

test('writes private handoff with unchanged context, bounded essentials and short pointer', async () => {
  const root = await makeTemp('handoff state ');
  try {
    for (const size of [172564, 500 * 1024, 1024 * 1024]) for (const [index, marker] of ['[wc:init]\n[wc:context succession]', '[wc:init]\n[wc:context restart]', '[wc:context restart]', '[wc:context import]'].entries()) {
      const context = { thread: 't', title: 'A "quoted" 🙂', assistant: true, project_lead: true, by: 'user', predecessor: { name: 'wc-old' }, step: { slug: 'plan' }, plan_files: ['PLAN.md'], slug: 'plan', import: { id: 'long-id-must-stay-' + 'z'.repeat(1100) }, follow_through: true, uncertain_first_message: true, unacknowledged_messages: ['u'], planning_assignments: ['a'], cards: [{ id: 'c1', title: 'Overlap' }, { id: 'c2', title: 'Overlap' }], recent_messages: ['🙂'], payload: '' };
      let length = size;
      while (true) { context.payload = 'x'.repeat(length); const actual = Buffer.byteLength(JSON.stringify(context)); if (actual === size) break; length += size - actual; }
      const original = `${marker}\n${JSON.stringify(context)}${index === 0 ? '\ntrailer' : (index === 3 ? '\npackage-line remainder' : '')}`;
      const saved = await handoff.writeHandoff(root, `wc-test-${size}-${index}`, original, 'submit');
      const parsed = JSON.parse(await fs.readFile(saved.handoff.file, 'utf8'));
      assert.deepEqual(parsed.context, context);
      assert.ok(Buffer.byteLength(JSON.stringify({ wc_private_handoff: true, essentials: parsed.essentials }, null, 2) + '\n') <= 24 * 1024);
      for (const key of ['step', 'plan_files', 'slug', 'import', 'follow_through', 'uncertain_first_message', 'unacknowledged_messages', 'planning_assignments']) assert.ok(Object.hasOwn(parsed.essentials, key) || parsed.essentials.look_up?.includes(key), key);
      assert.equal((await fs.stat(path.dirname(saved.handoff.file))).mode & 0o777, 0o700);
      assert.equal((await fs.stat(path.dirname(path.dirname(saved.handoff.file)))).mode & 0o777, 0o700);
      assert.equal((await fs.stat(saved.handoff.file)).mode & 0o777, 0o600);
      assert.ok(Buffer.byteLength(saved.handoff.prompt) < 4096);
      assert.match(saved.handoff.prompt, /session handoff-read/);
      if (index === 0) assert.match(saved.handoff.prompt, /trailer/);
      if (index === 3) assert.match(saved.handoff.prompt, /package-line remainder/);
      assert.equal(await handoff.readState({ handoff: saved.handoff }), 'unread');
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('refuses non-context messages and identifies changed or missing files', async () => {
  const root = await makeTemp('handoff state ');
  try {
    await assert.rejects(handoff.writeHandoff(root, 'wc-test-lead', 'ordinary text', 'x'), /handoff_invalid/);
    const saved = await handoff.writeHandoff(root, 'wc-test-lead', '[wc:context restart]\n{"thread":"t"}', 'x');
    await fs.writeFile(saved.handoff.file, 'changed');
    assert.equal(await handoff.checkHandoff(saved.handoff), 'changed');
    await fs.unlink(saved.handoff.file);
    assert.equal(await handoff.checkHandoff(saved.handoff), 'missing');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('bounded essentials preserve the original, ids and proofs while reporting every trim and omission', () => {
  const context = {
    sessionId: 'ID🙂'.repeat(500), proofToken: 'proof'.repeat(700),
    title: '🙂"'.repeat(3000), recent_messages: Array.from({ length: 90 }, (_, i) => ({ id: `m-${i}`, body: '🙂"'.repeat(900) })),
    open_cards: Array.from({ length: 90 }, (_, i) => ({ id: `c-${i}`, proof: `proof-${i}`, body: 'x'.repeat(900) })),
    cards: [], pinned: [], gallery: [], card_kinds: [],
  };
  for (let i = 0; i < 90; i++) context[`other_${i}`] = 'z'.repeat(1400);
  const copy = structuredClone(context);
  const essentials = handoff.buildEssentials(context);
  assert.deepEqual(context, copy);
  assert.ok(Buffer.byteLength(JSON.stringify({ wc_private_handoff: true, essentials }, null, 2) + '\n') <= 24 * 1024);
  assert.equal(essentials.sessionId, context.sessionId);
  assert.equal(essentials.proofToken, context.proofToken);
  assert.ok(essentials.look_up.includes('title'));
  assert.ok(essentials.look_up.includes('cards'));
  assert.ok(essentials.left_out.recent_messages > 0);
  assert.ok(essentials.left_out.open_cards > 0);
  assert.ok(essentials.look_up.includes('other_89') || Object.hasOwn(essentials, 'other_89'));
});

test('large 1 MiB essentials with thousands of entries and many keys stay fast and bounded', () => {
  const context = { recent_messages: Array.from({ length: 2000 }, (_, i) => ({ id: `m-${i}`, body: '🙂'.repeat(300) })),
    open_cards: Array.from({ length: 1500 }, (_, i) => ({ id: `c-${i}`, title: 'quoted " card '.repeat(30) })),
    pinned: [], gallery: [], card_kinds: [] };
  for (let i = 0; i < 150; i++) context[`key_${i}`] = 'x'.repeat(3000);
  const started = performance.now(); const essentials = handoff.buildEssentials(context); const elapsed = performance.now() - started;
  assert.ok(elapsed < 500, `buildEssentials took ${elapsed.toFixed(1)} ms under parallel suite load`);
  assert.ok(Buffer.byteLength(JSON.stringify({ wc_private_handoff: true, essentials }, null, 2) + '\n') <= 24 * 1024);
  assert.ok(essentials.left_out.recent_messages > 0);
  assert.ok(essentials.left_out.open_cards > 0);
  assert.ok(essentials.look_up.includes('key_149'));
});

test('context marker, supplementary code point cut, title caps and hostile state folders', async () => {
  const root = await makeTemp('handoff state with spaces ');
  try {
    assert.equal(handoff.isContextMessage('[wc:init]\n[wc:context restart] Thread state:\n{}'), true);
    assert.equal(handoff.isContextMessage('ordinary text'), false);
    const context = { thread: 't', title: '🙂'.repeat(300), by: 'b'.repeat(300), predecessor: { name: 'n'.repeat(300) }, payload: '🙂'.repeat(1100) };
    const saved = await handoff.writeHandoff(root, 'wc-title', `[wc:context restart]\n${JSON.stringify(context)}`);
    const parsed = JSON.parse(await fs.readFile(saved.handoff.file, 'utf8'));
    assert.deepEqual(parsed.context, context);
    assert.ok(parsed.essentials.payload.endsWith('… (shortened; full text under "context")'));
    assert.equal(Array.from(parsed.essentials.payload.slice(0, -'… (shortened; full text under "context")'.length)).length, 1000);
    const header = JSON.parse(saved.handoff.prompt.split('\n')[1]);
    assert.equal(Array.from(header.title).length, 200);
    assert.equal(Array.from(header.by).length, 200);
    assert.equal(Array.from(header.predecessor.name).length, 200);
    assert.ok(Buffer.byteLength(saved.handoff.prompt) < 4096);
    const nextAttempt = await handoff.writeHandoff(root, 'wc-title', '[wc:context restart]\n{"thread":"t"}');
    assert.notEqual(nextAttempt.handoff.id, saved.handoff.id);
    assert.equal((await fs.readdir(path.dirname(saved.handoff.file))).filter(name => name.endsWith('.json')).length, 2);
    const linkedRoot = path.join(root, 'linked state');
    await fs.mkdir(linkedRoot);
    const target = path.join(root, 'real'); await fs.mkdir(target);
    await fs.symlink(target, path.join(linkedRoot, 'handoffs'));
    await assert.rejects(handoff.writeHandoff(linkedRoot, 'wc-link', '[wc:context restart]\n{}'), /handoff_write_failed/);
    const privateRoot = path.join(root, 'foreign'); await fs.mkdir(privateRoot);
    if (typeof process.getuid === 'function' && process.getuid() !== 0) {
      try {
        await fs.chown(privateRoot, 0, 0);
        await assert.rejects(handoff.writeHandoff(privateRoot, 'wc-owner', '[wc:context restart]\n{}'), /handoff_write_failed/);
      } catch (error) { if (error.code !== 'EPERM') throw error; }
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
