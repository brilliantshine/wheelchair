'use strict';

const { appError } = require('./state');

async function resolveIssues(linear, entry, rows) {
  const names = [...new Set(rows.filter(row => row?.action === 'link' && typeof row.issue === 'string' && /^[a-z][a-z0-9]*-\d+$/i.test(row.issue)).map(row => row.issue.toUpperCase()))];
  const found = new Map();
  if (!names.length) return found;
  let after = null;
  do {
    const page = await linear.issues({ filter: { identifiers: names, [entry.follow.kind === 'team' ? 'team_id' : 'project_id']: entry.follow.id }, after });
    for (const issue of page.items) found.set(issue.identifier.toUpperCase(), issue.id);
    after = page.next;
  } while (after);
  return found;
}

async function save(hub, source, input) {
  if (Object.keys(input).some(key => !['calling_session', 'action', 'follow_update_submit_id', 'rows'].includes(key))) throw appError(400, 'Unknown input field.');
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 50) throw appError(400, 'Choose 1–50 rows.');
  const scope = { machine: source.machine, project: source.project };
  const { item, entry, linear } = await hub.linearBoard.scoped(scope);
  const job = await hub.linearSetup.store.get(item.key);
  if (!job || !['comparing', 'ready'].includes(job.state) || job.approved_at) throw appError(409, 'This setup has already started.');
  let issues, lookupError;
  try { issues = await resolveIssues(linear, entry, input.rows); }
  catch (error) { if (!error.kind && !error.status) throw error; lookupError = error; }
  const rows = [];
  const failures = [];
  for (const [index, row] of input.rows.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(key => !['item', 'action', 'reason', 'issue', 'team', 'title', 'description', 'into'].includes(key))) {
      failures[index] = appError(422, 'Invalid proposal.'); rows.push({ item: row?.item }); continue;
    }
    const translated = { ...row };
    if (row?.team !== undefined) {
      const team = entry.teams.find(value => value.key === row.team);
      if (!team) failures[index] = appError(422, 'Linear has no such team.');
      else translated.team_id = team.id;
      delete translated.team;
    }
    if (row?.action === 'link' && typeof row.issue === 'string') {
      const id = issues?.get(row.issue.toUpperCase());
      if (lookupError) failures[index] = lookupError;
      else if (!id) failures[index] = appError(422, 'Linear has no such issue.');
      else translated.issue = id;
    }
    rows.push(translated);
  }
  const result = await hub.linearSetup.saveProposals({ ...scope, rows, lookupErrors: failures });
  return { ok: true, rows: result.rows };
}
module.exports = { save };
