'use strict';
// Blocked reasons from engine operations are thrown as Error messages.
const fs = require('node:fs');
const path = require('node:path');
const unity = require('./win-unity');
const godot = require('./win-godot');
const engines = { unity: { label: 'Unity', ...unity }, godot: { label: 'Godot', ...godot } };
function toolEngine(args = []) {
  if (args.includes('mcp-for-unity')) return 'unity';
  return args.includes('godot-ai') && args.includes('attach') ? 'godot' : null;
}
function marker(worktree) { return fs.existsSync(path.join(worktree, 'ProjectSettings', 'ProjectVersion.txt')); }
function engineFor(worktree, session = {}) {
  if (marker(worktree)) return 'unity';
  return session.editor_tools?.includes('godot') && godot.findProject(worktree) ? 'godot' : null;
}
function gateEngines(copy, { marker: includeMarker = false } = {}) {
  const state = copy.state || {};
  const records = (copy.apps || []).filter(a => a.running && a.kind === 'editor' && (!copy.key || a.copyKey === copy.key));
  const result = [];
  if (state.unity_used || records.some(a => (a.engine || 'unity') === 'unity') || (includeMarker && copy.worktree && marker(copy.worktree))) result.push('unity');
  if (state.godot_tool || state.godot_used || records.some(a => a.engine === 'godot')) result.push('godot');
  return result;
}
module.exports = { toolEngine, engineFor, gateEngines, engines };
