'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

async function popupFixture(ctx, page, html) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'popup-fixture');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'one.html'), html);
  await fs.writeFile(path.join(dir, 'two.html'), '<h1>Second screen</h1>');
  await ctx.patch(made.id, (t) => {
    t.worktree = worktree;
    t.slug = 'dark';
  });
  const cards = [];
  for (const name of ['one', 'two'])
    cards.push(
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: name, title: name, format: 'mockup', width: 390, height: 300 }),
    );
  await ctx.patch(made.id, (t) => {
    t.gallery = {
      versions: [
        { id: 'v1', origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: cards.map((card) => card.id) },
      ],
      current: 'v1',
      publications: {},
      recoveries: {},
      warning: null,
    };
  });
  return { made, cards };
}

module.exports = { popupFixture };
