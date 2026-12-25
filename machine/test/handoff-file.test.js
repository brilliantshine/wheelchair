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

test('large 1 MiB essentials with thousands of entries and many keys stay bounded', () => {
  const context = { recent_messages: Array.from({ length: 2000 }, (_, i) => ({ id: `m-${i}`, body: '🙂'.repeat(300) })),
    open_cards: Array.from({ length: 1500 }, (_, i) => ({ id: `c-${i}`, title: 'quoted " card '.repeat(30) })),
    pinned: [], gallery: [], card_kinds: [] };
  for (let i = 0; i < 150; i++) context[`key_${i}`] = 'x'.repeat(3000);
  const essentials = handoff.buildEssentials(context);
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

// Shapes as viewer/app/succession.js handoffContext and viewer/app/threads.js restartContextState write them.
function realContext(bytes, { gated }) {
  const card = i => ({ id: `card-${i}`, kind: i % 3 ? 'progress' : 'needs', title: `Card ${i} "quoted" 🙂`, body: 'é'.repeat(300), answered: i % 2 ? 'yes' : null });
  const context = {
    thread: 't1', title: 'A long thread', slug: 'plan', by: 'assistant',
    ...(gated ? { step: 'implementing', plan_files: ['docs/plans/plan/PLAN.md'], predecessor: { name: 'wc-old-lead' } } : {}),
    recent_messages: Array.from({ length: 20 }, (_, i) => ({ id: `message-${i}`, at: `2026-12-21T00:00:${i}`, text: `${i} ${'🙂 word '.repeat(400)}` })),
    children: Array.from({ length: 6 }, (_, i) => ({ name: `wc-t1-worker-${i}`, role: 'worker', status: 'ready' })),
    unacknowledged_messages: [{ id: 'u1', text: 'waiting' }], pinned: { offer: 'card-1' }, gallery: [], card_kinds: { needs: 1 },
    cards: [],
  };
  while (Buffer.byteLength(JSON.stringify(context.cards)) < bytes) for (let i = 0; i < 50; i++) context.cards.push(card(context.cards.length));
  if (gated) context.open_cards = context.cards.filter(item => !item.answered);
  return context;
}

test('real contexts fill the essentials: newest messages and cards stay, and look_up names top-level keys', async () => {
  const root = await makeTemp('handoff state ');
  try {
    for (const bytes of [2000, 172564, 1024 * 1024]) for (const [marker, gated, tail] of [
      ['[wc:init]\n[wc:context succession]', true, ''], ['[wc:init]\n[wc:context restart]', true, ''],
      ['[wc:context restart] Thread state:', false, ''], ['[wc:context import] Thread state:', false, '\nPart of package P; your part: I — scope'],
    ]) {
      const context = realContext(bytes, { gated });
      const started = performance.now();
      handoff.buildEssentials(context);
      assert.ok(performance.now() - started < 1000, 'essentials are quick to build');
      const { handoff: saved } = await handoff.writeHandoff(root, 'wc-real', `${marker}\n${JSON.stringify(context)}${tail}`);
      const { essentials, context: kept } = JSON.parse(await fs.readFile(saved.file, 'utf8'));
      assert.deepEqual(kept, context);
      const size = Buffer.byteLength(`${JSON.stringify({ wc_private_handoff: true, essentials }, null, 2)}\n`);
      assert.ok(size <= 24 * 1024, String(size));
      assert.equal(essentials.recent_messages.at(-1).id, 'message-19');
      const open = context.cards.filter(item => !item.answered);
      assert.equal(essentials.open_cards.at(-1).id, open.at(-1).id);
      assert.equal(essentials.open_cards.length + (essentials.left_out?.open_cards || 0), open.length);
      assert.equal(essentials.recent_messages.length + (essentials.left_out?.recent_messages || 0), 20);
      if (bytes > 2000) assert.ok(size > 22 * 1024, `only ${size} bytes used`);
      assert.deepEqual(essentials.children, context.children);
      for (const key of ['cards', 'pinned', 'gallery', 'card_kinds', 'recent_messages']) assert.ok(essentials.look_up.includes(key), key);
      for (const key of essentials.look_up) assert.ok(key === 'open_cards' || Object.hasOwn(context, key), key);
      if (tail) assert.ok(saved.prompt.endsWith(tail));
      assert.equal(saved.prompt.startsWith(marker), true);
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('essentials stay bounded with a thousand keys, one huge object and thousands of numbers', () => {
  for (const context of [
    Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, 'v'.repeat(20)])),
    { slug: 'plan', state: Object.fromEntries(Array.from({ length: 20000 }, (_, i) => [`k${i}`, i])) },
    { slug: 'plan', numbers: Array.from({ length: 20000 }, (_, i) => i) },
  ]) {
    const essentials = handoff.buildEssentials(context);
    assert.ok(Buffer.byteLength(`${JSON.stringify({ wc_private_handoff: true, essentials }, null, 2)}\n`) <= 24 * 1024);
    for (const key of Object.keys(context)) assert.ok(Object.hasOwn(essentials, key) || essentials.look_up.includes(key), key);
  }
});

test('a symlinked session folder is refused and a failed write leaves no file', async () => {
  const root = await makeTemp('handoff state ');
  try {
    await fs.mkdir(path.join(root, 'handoffs'), { mode: 0o700 }); await fs.mkdir(path.join(root, 'elsewhere'));
    await fs.symlink(path.join(root, 'elsewhere'), path.join(root, 'handoffs', 'wc-link'));
    await assert.rejects(handoff.writeHandoff(root, 'wc-link', '[wc:context restart]\n{}'), /handoff_write_failed/);
    assert.deepEqual(await fs.readdir(path.join(root, 'elsewhere')), []);
    const rename = fs.rename; fs.rename = async () => { throw new Error('disk'); };
    try { await assert.rejects(handoff.writeHandoff(root, 'wc-disk', '[wc:context restart]\n{}'), /disk/); } finally { fs.rename = rename; }
    assert.deepEqual(await fs.readdir(path.join(root, 'handoffs', 'wc-disk')), []);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
