'use strict';
const planning = require('../planning');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./constants');
const { die } = require('./values');
const connectors = require('../../../connectors');

const PERMISSION_MODES = { auto: 'auto', bypass: 'bypassPermissions' };
const CODEX_MODES = ['sandboxed', 'unrestricted'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const ROLE_CARDS = { lead: ['cards.md', 'cards-lead.md'], 'sub-lead': ['cards.md'], worker: ['cards.md'], mapper: ['cards.md'], designer: ['cards.md'], reviewer: [], verifier: [], researcher: [] };
const ROLE_REALISM = new Set(['lead', 'sub-lead', 'reviewer', 'verifier']);
const ROLE_REPO_LAW = new Set(['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']);
function composeRolePrompt(input) {
  const first = `Role: ${input.role}`;
  const drafting = planning.isPlanning(input);
  if (!drafting && input.role_prompt && !['assistant', 'project-lead'].includes(input.prompt_role)) return `${first}\n${input.role_prompt}`;
  const cards = ROLE_CARDS[input.role] || [];
  const header = cards.length ? 'Your role rules and card rules are below, already loaded: do not read these files again unless this text is no longer in your context.' : 'Your role rules are below, already loaded: do not read these files again unless this text is no longer in your context.';
  const read = file => fs.readFileSync(path.join(ROOT, 'protocol', 'app', file), 'utf8').trimEnd();
  const parts = [`${first}\n${header} \`<root>\` is \`${ROOT}\`.`, read(drafting ? 'planning-sub-lead.md' : `${['assistant', 'project-lead'].includes(input.prompt_role) ? input.prompt_role : input.role}.md`)];
  if (input.package_coordinator === true && input.role === 'lead' && !['assistant', 'project-lead'].includes(input.prompt_role)) parts.push(`--- coordinator.md ---\n${read('coordinator.md')}`);
  if (!['assistant', 'project-lead'].includes(input.prompt_role) && ROLE_REALISM.has(input.role)) parts.push(`--- realism.md ---\n${read('realism.md')}`);
  if (!['assistant', 'project-lead'].includes(input.prompt_role) && ROLE_REPO_LAW.has(input.role)) parts.push(`--- repo-law.md ---\n${read('repo-law.md')}`);
  for (const file of cards) parts.push(`--- ${file} ---\n${read(file)}`);
  const layers = typeof input.role_layers === 'string' ? input.role_layers.trim() : '';
  if (layers) parts.push(layers);
  if (drafting) {
    const members = Object.entries(input.input_members || {});
    parts.push(`Your snapshot is pinned at commit ${input.input_commit}.${members.length ? ` Repositories: ${members.map(([alias, sha]) => `${alias} at ${sha}`).join(', ')}.` : ''}`);
  }
  if (input.prompt_role === 'project-lead') parts.push(`Your project: ${input.project} on ${input.project_machine}, at ${input.project_dir}. Your read-only copy of it is ${input.project_lead_folder}. Your conversation ID is ${input.thread_id}.`);
  if (input.project_lead_helper === true) parts.push(`Your project is on ${input.project_machine}${input.project_dir ? `, at ${input.project_dir}` : ''}. Your read-only copy of it is ${input.project_lead_folder}.`);
  return parts.join('\n\n');
}
// Validates the optional start fields; returns the normalised ones.
function startOptions(input) {
  if (input.shared_tools !== undefined && (!input.shared_tools || typeof input.shared_tools !== 'object' || Array.isArray(input.shared_tools) || Object.keys(input.shared_tools).some(key => !['repo', 'candidates'].includes(key)) || typeof input.shared_tools.repo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.shared_tools.repo) || !Array.isArray(input.shared_tools.candidates) || !input.shared_tools.candidates.every(p => typeof p === 'string' && path.isAbsolute(p)))) die('invalid shared_tools');
  const mode = input.permission_mode === undefined || input.permission_mode === null ? 'bypass' : input.permission_mode;
  if (!Object.hasOwn(PERMISSION_MODES, mode)) die('permission_mode must be auto or bypass');
  const codexMode = input.codex_mode === undefined ? 'unrestricted' : input.codex_mode;
  if (!CODEX_MODES.includes(codexMode)) die('codex_mode must be sandboxed or unrestricted');
  if (input.effort !== undefined && input.effort !== null && !EFFORTS.includes(input.effort)) die(`effort must be one of ${EFFORTS.join(', ')}`);
  if (input.role_layers !== undefined && input.role_layers !== null && typeof input.role_layers !== 'string') die('role_layers must be text');
  const limit = input.compaction_limit ?? null, bounds = connectors.manifest(input.cli)?.settings?.compaction;
  if (limit !== null && (!bounds || !Number.isInteger(limit) || limit < bounds.min || limit > bounds.max)) die('invalid compaction_limit');
  return { permission_mode: mode, codex_mode: codexMode, effort: input.effort || null, compaction_limit: limit };
}
module.exports = { composeRolePrompt, startOptions, PERMISSION_MODES, CODEX_MODES, EFFORTS, ROLE_CARDS, ROLE_REALISM, ROLE_REPO_LAW };
