'use strict';

const { missingLabels } = require('../linear-board/match');
const { validateResource } = require('../linear/resources');

function derive(job, board, entry, category) {
  if (job.approved_at && (category == null || job.labels.some(row => row.category === category))) return job.labels;
  const labels = [];
  for (const group of board.groups) {
    if (job.approved_at && group.id !== category) continue;
    const rows = job.rows.filter(row => row.action === 'create' && row.category === group.id);
    if (!rows.length) continue;
    const teams = entry.teams.filter(team => rows.some(row => row.team_id === team.id));
    const missing = missingLabels([group], entry.labels, teams)[0];
    if (!missing.missing_label_in.length) continue;
    const team_id = entry.follow?.kind === 'team' ? entry.follow.id : null;
    const previous = job.labels.find(row => row.category === group.id && row.team_id === team_id && row.name === group.name);
    const row = { category: group.id, name: group.name, team_id, wanted: previous?.wanted ?? true,
      id: previous?.id ?? null, attempt: previous?.attempt ?? 0, result: previous?.result ?? null };
    try { validateResource('label', { name: row.name, ...(team_id ? { team_id } : {}) }); }
    catch (error) {
      if (error.kind !== 'invalid') throw error;
      row.wanted = false;
      row.result = { status: 'refused', text: "Can't be a Linear label" };
    }
    labels.push(row);
  }
  return job.approved_at ? [...job.labels, ...labels] : labels;
}
module.exports = { derive };
