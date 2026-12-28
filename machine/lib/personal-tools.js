'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { constants } = require('node:fs');
const { entryReason, serverLabel } = require('./project-mcp');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// These are the AI's own files. Read them only; in particular, never copy login state.
async function readPersonalTools({ cli, home, accountDir, kimiHome, project, worktree }) {
  if (!['claude', 'kimi', 'agy'].includes(cli)) return { project: {}, general: {}, warnings: [] };
  const file = cli === 'claude' ? path.join(accountDir || home, '.claude.json') :
    cli === 'kimi' ? path.join(kimiHome || path.join(home, '.kimi-code'), 'mcp.json') :
      path.join(home, '.gemini', 'config', 'mcp_config.json');
  let text;
  try {
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      if (!(await handle.stat()).isFile()) throw Error('not a file');
      text = await handle.readFile('utf8');
    } finally { await handle.close(); }
  } catch (error) {
    if (error.code === 'ENOENT') return { project: {}, general: {}, warnings: [] };
    return { project: {}, general: {}, warnings: [{ names: [], text: `${path.basename(file)}: could not be read` }] };
  }
  let data;
  try { data = JSON.parse(text); } catch {
    return { project: {}, general: {}, warnings: [{ names: [], text: `${path.basename(file)}: invalid JSON` }] };
  }
  if (!object(data)) return { project: {}, general: {}, warnings: [{ names: [], text: `${path.basename(file)}: invalid configuration` }] };
  const warnings = [];
  function entries(value) {
    const result = Object.create(null);
    if (value === undefined) return result;
    if (!object(value)) { warnings.push({ names: [], text: `${path.basename(file)}: invalid server list` }); return result; }
    for (const [name, entry] of Object.entries(value)) {
      if (entryReason(name, entry)) warnings.push({ names: [name], text: `${serverLabel(name)}: skipped: invalid server entry` });
      else Object.defineProperty(result, name, { value: entry, enumerable: true });
    }
    return result;
  }
  const general = entries(data.mcpServers);
  const personalProject = Object.create(null);
  if (cli === 'claude' && object(data.projects)) {
    for (const key of new Set([project, worktree].filter(Boolean))) {
      const rows = entries(data.projects[key]?.mcpServers);
      for (const [name, entry] of Object.entries(rows)) Object.defineProperty(personalProject, name, { value: entry, enumerable: true, configurable: true });
    }
  }
  return { project: personalProject, general, warnings };
}
// Higher-priority sources claim a name even if a lower-priority source also has it.
function mergePersonalTools(personal, projectServers = {}) {
  const servers = Object.create(null), warnings = [...personal.warnings];
  const reserved = new Set(['wheelchair', 'wheelchair-private-tools']);
  for (const source of [personal.project, projectServers, personal.general]) {
    for (const [name, entry] of Object.entries(source)) {
      if (reserved.has(name)) {
        if (source !== projectServers) warnings.push({ names: [name], text: `${serverLabel(name)}: reserved for Wheelchair; personal server ignored` });
        continue;
      }
      if (!Object.hasOwn(servers, name)) Object.defineProperty(servers, name, { value: entry, enumerable: true });
    }
  }
  return { servers, warnings };
}
module.exports = { readPersonalTools, mergePersonalTools };
