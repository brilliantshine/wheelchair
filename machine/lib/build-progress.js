'use strict';

const STATUSES = new Set(['pending', 'in_progress', 'done', 'blocked']);

function cells(line) {
  return line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim());
}

// PLAN.md is a hand-edited document. Reject an incomplete snapshot rather than
// publishing a lower total by silently skipping a malformed row.
function parseTasks(markdown) {
  const sections = markdown.split(/^## Implementation Tasks[ \t]*$/m);
  if (sections.length !== 2) return null;
  const section = sections[1]?.split(/^#{1,2} /m)[0];
  if (!section) return null;
  const lines = section.split('\n').map(line => line.trim());
  const headerAt = lines.findIndex(line => line.startsWith('|'));
  if (headerAt === -1) return null;
  const header = cells(lines[headerAt]);
  if (lines.slice(headerAt + 2).some((line, i, rest) => line.startsWith('|') && rest[i + 1]?.startsWith('|') && cells(rest[i + 1]).every(cell => /^:?-{3,}:?$/.test(cell)))) return null;
  if (header.filter(cell => ['#', 'ID', 'Task'].includes(cell)).length !== 1 || header.filter(cell => cell === 'Objective').length !== 1 || header.filter(cell => cell === 'Status').length !== 1) return null;
  const idColumn = header.findIndex(cell => ['#', 'ID', 'Task'].includes(cell));
  const titleColumn = header.indexOf('Objective');
  const statusColumn = header.indexOf('Status');
  if ([idColumn, titleColumn, statusColumn].includes(-1)) return null;
  const separator = cells(lines[headerAt + 1] || '');
  if (separator.length !== header.length || !separator.every(cell => /^:?-{3,}:?$/.test(cell))) return null;

  const tasks = [];
  const ids = new Set();
  let ended = false;
  for (const line of lines.slice(headerAt + 2)) {
    if (!line && tasks.length === 0) continue;
    if (!line.startsWith('|')) { ended = true; continue; }
    if (ended) return null;
    const row = cells(line);
    if (row.length !== header.length) return null;
    const id = row[idColumn].replace(/^`([^`]+)`$/, '$1');
    const title = row[titleColumn].replace(/\\\|/g, '|').replace(/[\v\f\u0085\u2028\u2029]/g, ' ');
    const status = row[statusColumn].replace(/^`([^`]+)`$/, '$1');
    if (!id || ids.has(id) || !title || !STATUSES.has(status)) return null;
    ids.add(id);
    tasks.push({ id, title, status });
  }
  return tasks;
}

function buildProgress(markdown) {
  if (markdown.match(/^status:[ \t]*([^\r\n]*)/m)?.[1].trim() !== 'implementing') return undefined;
  const tasks = parseTasks(markdown);
  if (!tasks || tasks.some(task => task.id.length > 40)) return null;
  const done = tasks.filter(task => task.status === 'done').length;
  return { done, total: tasks.length, ...(tasks.length > 0 && tasks.length <= 100 ? { tasks: tasks.map(task => ({ ...task, title: task.title.slice(0, 200) })) } : {}) };
}

module.exports = { buildProgress, parseTasks };
