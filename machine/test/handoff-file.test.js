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
      const original = `${marker}\n${JSON.stringify(context)}${index === 0 ? '\ntrailer' : ''}`;
      const saved = await handoff.writeHandoff(root, `wc-test-${size}-${index}`, original, 'submit');
      const parsed = JSON.parse(await fs.readFile(saved.handoff.file, 'utf8'));
      assert.deepEqual(parsed.context, context);
      assert.ok(Buffer.byteLength(JSON.stringify(parsed.essentials, null, 2)) <= 24 * 1024);
      for (const key of ['step', 'plan_files', 'slug', 'import', 'follow_through', 'uncertain_first_message', 'unacknowledged_messages', 'planning_assignments']) assert.ok(Object.hasOwn(parsed.essentials, key) || parsed.essentials.look_up?.includes(key), key);
      assert.equal((await fs.stat(path.dirname(saved.handoff.file))).mode & 0o777, 0o700);
      assert.equal((await fs.stat(saved.handoff.file)).mode & 0o777, 0o600);
      assert.ok(Buffer.byteLength(saved.handoff.prompt) < 4096);
      assert.match(saved.handoff.prompt, /session handoff-read/);
      if (index === 0) assert.match(saved.handoff.prompt, /trailer/);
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
