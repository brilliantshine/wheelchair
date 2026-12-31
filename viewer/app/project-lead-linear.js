'use strict';

const { appError } = require('./state');

async function save(hub, source, input) {
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 50) throw appError(400, 'Choose 1–50 rows.');
  const scope = { machine: source.machine, project: source.project };
  const { item, entry, linear } = await hub.linearBoard.scoped(scope);
  const job = await hub.linearSetup.store.get(item.key);
  if (!job || !['comparing', 'ready'].includes(job.state) || job.approved_at) throw appError(409, 'This setup has already started.');
  const rows = [];
  const failures = new Map();
  for (const [index, row] of input.rows.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(key => !['item', 'action', 'reason', 'issue', 'team', 'title', 'description', 'into'].includes(key))) {
      failures.set(index, 'Invalid proposal.'); rows.push({ item: row?.item }); continue;
    }
    const translated = { ...row };
    if (row?.team !== undefined) {
      const team = entry.teams.find(value => value.key === row.team);
      if (!team) failures.set(index, 'Linear has no such team.');
      else translated.team_id = team.id;
      delete translated.team;
    }
    if (row?.action === 'link' && typeof row.issue === 'string') {
      const page = await linear.issues({ filter: { text: row.issue, [entry.follow.kind === 'team' ? 'team_id' : 'project_id']: entry.follow.id } });
      const issue = page.items.find(value => value.identifier === row.issue);
      if (!issue) failures.set(index, 'Linear has no such issue.');
      else translated.issue = issue.id;
    }
    rows.push(translated);
  }
  const sent = rows.filter((_, index) => !failures.has(index));
  const result = sent.length ? await hub.linearSetup.saveProposals({ ...scope, rows: sent }) : { rows: [] };
  let at = 0;
  return { ok: true, rows: rows.map((row, index) => failures.has(index) ? { item: row?.item || null, saved: false, error: failures.get(index) } : result.rows[at++]) };
}
module.exports = { save };
