'use strict';

const assert = require('node:assert/strict');
const { api } = require('./app');
const { canonical, record } = require('../../app/completion-merges');

const vivarium = '/tmp/vivarium';
const wheelchair = '/tmp/wheelchair';
const titles = [
  'Add a game from a GitHub link or a zip',
  'Accept bots in any language online',
  'Build Tetris in its own repo',
  'Add games from private repos',
  'Settle the game format and sandbox games',
  'Move Colony and Connect Four into their own repos',
];

async function seedProjectSidebar(ctx) {
  const make = (project, title) => ctx.make({ project, title, cli: 'claude' });
  const pkg = await make(vivarium, 'Modular games');
  const members = new Map();
  for (const [index, name, stage, lead] of [[0, 'zip', 'planning', 'Ella'], [1, 'bots', 'implementing', 'Grace'], [4, 'sandbox', 'done', 'Nora'], [5, 'repos', 'done', 'Nova']]) {
    const member = await make(index === 0 ? wheelchair : vivarium, titles[index]);
    members.set(index, member.id);
    await ctx.patch(member.id, t => {
      Object.assign(t, { package_of: pkg.id, package_item: name, slug: 'module-' + name, last_status: stage, lead_name: lead });
      Object.assign(t.sessions[0], { live: index < 2, ready: true, turn_ended: index >= 2 });
      if (index >= 4) {
        const pr_url = 'https://github.com/example/vivarium/pull/' + (index + 1);
        const head = 'b'.repeat(40);
        t.cards.push({ id: 'shipped', kind: 'done', pr_url, head, at: '2026-12-01T10:00:00Z' });
        if (index === 4) record(t, canonical(t), [{ pr_url, state: 'MERGED', head }]);
        else t.archived = true;
      }
    });
  }
  await ctx.patch(pkg.id, t => {
    t.package = { items: ['zip', 'bots', 'tetris', 'private', 'sandbox', 'repos'].map((id, index) => ({
      id, title: titles[index], thread: members.get(index) || null, needs: index === 2 || index === 3 ? ['bots'] : [],
    })) };
  });
  const other = await make(wheelchair, 'Linear connector and project board sync');
  const sync = await make(wheelchair, 'Sync Linear issue status to project board');
  await ctx.patch(sync.id, t => {
    Object.assign(t, { package_of: other.id, package_item: 'sync', slug: 'linear-sync', last_status: 'implementing', lead_name: 'Daniel' });
    Object.assign(t.sessions[0], { live: true, ready: true, turn_ended: false });
  });
  await ctx.patch(other.id, t => {
    t.package = { items: [
      { id: 'sync', title: sync.title, thread: sync.id, needs: [] },
      ...['Labels', 'Priorities', 'Assignments'].map(title => ({ id: title, title, thread: null, needs: ['sync'] })),
      ...['Import', 'Connect', 'Settings', 'Links'].map(title => ({ id: title, title, thread: 'fixture-' + title, needs: [], archived: true })),
    ] };
  });
  const settings = await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
  assert.equal(settings.status, 200);
  const lead = await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: wheelchair } });
  assert.equal(lead.status, 200);
  await ctx.patch(lead.body.thread, t => {
    t.cards.push({ id: 'ask', kind: 'needs', title: 'Choose release ownership', body: 'Choose.', at: '2026-12-01T10:00:00Z' });
  });
  const archive = await make(wheelchair, 'Archived reference');
  await ctx.patch(archive.id, t => { t.archived = true; });
  return { packageId: pkg.id, current: members.get(0), archivedMember: members.get(5), otherId: other.id, otherLeadId: lead.body.thread };
}

module.exports = { seedProjectSidebar, titles };
