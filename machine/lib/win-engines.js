'use strict';
// Blocked reasons from engine operations are thrown as Error messages.
const fs = require('node:fs');
const path = require('node:path');
const unity = require('./win-unity');
const godot = require('./win-godot');
const engines = {
  unity: {
    label: 'Unity', blocksOnGames: false, rescanAfterQuit: false,
    recordFields: () => ({}), recordProgram: () => 'Unity.exe', resultFields: () => ({}),
    batchReason: 'A Unity batch job is using this copy.', batchAction: 'Wait for the batch job to finish and retry.',
    discover: async ctx => ({ ...await unity.discover(ctx.winEnv, ctx.copy.windows), games: [] }),
    prepareOpen: async ctx => ({ program: unity.resolveEditor(ctx.winEnv, unity.readVersion(ctx.worktree)), argv: ['-projectPath', ctx.copy.windows], env: [], projectPath: ctx.copy.windows }),
    identityAlive: (ctx, pid, created) => unity.identityAlive(ctx.winEnv, pid, created),
    requestQuit: (ctx, pid, created) => unity.requestQuit(ctx.winEnv, pid, created),
  },
  godot: {
    label: 'Godot', blocksOnGames: true, rescanAfterQuit: true,
    recordFields: () => ({ engine: 'godot' }), recordProgram: editor => editor.name,
    resultFields: (program, unsaved, note) => ({ program, unsaved: !!unsaved, ...(note ? { note } : {}) }),
    batchReason: 'A Godot command is still using this copy.', batchAction: 'Wait for it to finish and retry.',
    discover: ctx => godot.discover(ctx.winEnv, ctx.copy.windows, ctx.names, ctx.stateDir),
    prepareOpen: async ctx => {
      const facts = godot.checkProject(ctx.worktree);
      if (!facts) throw new Error('No Godot project was found.');
      const projectWindows = path.win32.join(ctx.copy.windows, ...path.relative(ctx.worktree, facts.project).split(path.sep).filter(Boolean));
      return { program: await godot.resolveEditor(ctx.winEnv, ctx.stateDir, facts), argv: ['--editor', '--path', projectWindows], env: [['GODOT_AI_DISABLE_TELEMETRY', 'true']], projectPath: ctx.copy.windows, project_windows: projectWindows, ...(facts.note ? { note: facts.note } : {}) };
    },
    identityAlive: (ctx, pid, created) => godot.identityAlive(ctx.winEnv, pid, created),
    requestQuit: (ctx, pid, created) => godot.requestQuit(ctx.winEnv, pid, created),
  },
};
function toolEngine(args = []) {
  if (args.includes('mcp-for-unity')) return 'unity';
  return args.includes('godot-ai') && args.includes('attach') ? 'godot' : null;
}
function marker(worktree) { return fs.existsSync(path.join(worktree, 'ProjectSettings', 'ProjectVersion.txt')); }
function engineFor(worktree, session = {}) {
  if (marker(worktree)) return 'unity';
  return session.editor_tools?.includes('godot') && godot.findProject(worktree) ? 'godot' : null;
}
function engineOf(record) { return record.engine || 'unity'; }
function gateEngines(copy, { marker: includeMarker = false } = {}) {
  if (!copy.key) throw new Error('Copy key is required.');
  for (const field of ['state', 'apps', 'worktree']) if (copy[field] == null || (field === 'worktree' && !copy[field])) throw new Error(`Copy ${field} is required.`);
  const state = copy.state;
  const records = copy.apps.filter(a => a.running && a.kind === 'editor' && a.copyKey === copy.key);
  const result = [];
  if (state.unity_used || records.some(a => engineOf(a) === 'unity') || (includeMarker && copy.worktree && marker(copy.worktree))) result.push('unity');
  if (state.godot_tool || state.godot_used || records.some(a => engineOf(a) === 'godot')) result.push('godot');
  return result;
}
module.exports = { toolEngine, engineFor, gateEngines, engineOf, engines };
