'use strict';
const connectors = require('../../connectors');
const { findProject, UserError } = require('./win-godot');
const sandboxed = session => { const m = connectors.manifest(session.cli); return !!(m?.capabilities.sandbox && connectors.machine(m.cli).sandboxed(session)); };

function promptLines({ health, wsl, loaded, mcp, copy, cli, codexMode, unityProject, role, root, version, unityExists, worktree }) {
  const lines = [];
  if (health?.ok === false) lines.push(`Windows bridge: not working on this machine (${health.reason}). Don't rely on \`wc.js win\` until the user fixes it.`);
  const unityTool = loaded.some(entry => entry.unity === true || (entry.windows && entry.engine === 'unity'));
  const godotTool = loaded.some(entry => entry.engine === 'godot');
  if (godotTool) {
    const cmd = `node ${root}/viewer/app/wc.js win`;
    const restricted = sandboxed({ cli, codex_mode: codexMode });
    if (!wsl) {
      let project;
      try { project = findProject(worktree); } catch (error) { if (!(error instanceof UserError)) throw error; }
      const projectPath = project ? `\`${project}\`` : `the folder in checkout \`${worktree}\` that holds \`project.godot\``;
      lines.push(`Call \`session_manage\` with op \`list\` and find the session whose \`project_path\` is ${projectPath} (ignore case, slash direction and a trailing slash). Pass its \`session_id\` on every Godot call; calls without it are refused. List again after any reopen.`);
      lines.push("Wheelchair blocks `session_activate`, `client_manage`, Godot AI's own quit, calls without `session_id` and `godot://` resources other than `godot://sessions`. Ask the user to close Godot when it must close.");
      lines.push("If your checkout isn't listed, ask the user to open it in Godot.");
    } else if (role === 'researcher') lines.push("Godot can't be opened from this session; don't use its tools.");
    else {
      const action = role === 'worker' ? 'ask your starter and pause' : role === 'verifier' ? 'return COULD NOT TRY' : 'report it and stop';
      lines.push(copy ? `Godot: your project copy on Windows is \`${copy}\`.` : `Godot: run \`${cmd} info\` to get your project copy's Windows path (\`copy_windows\`); if it is null, wait and run it again.`);
      lines.push(`Check \`${cmd} editor --status\` first. If absent, ${restricted ? (role === 'worker' ? 'ask your starter to open Godot and pause' : role === 'verifier' ? 'return COULD NOT TRY' : 'report that opening Godot is blocked by the sandbox') : `run \`${cmd} editor\``}. If starting, wait. Never open Godot another way.`);
      lines.push(`Then call \`session_manage\` with op \`list\` and find the session whose \`project_path\` is \`project_windows\` from \`${cmd} editor --status\` (ignore case, slash direction and a trailing slash). Pass its \`session_id\` on every Godot call; calls without it are refused. List again after any reopen.`);
      lines.push(`Wheelchair blocks \`session_activate\`, \`client_manage\`, Godot AI's own quit, calls without \`session_id\` and \`godot://\` resources other than \`godot://sessions\`. Close only with \`${cmd} editor --close\`; it lets Godot ask about unsaved work.`);
      lines.push(restricted ? `A first open imports every asset and can take several minutes. If the editor is still not listed after ten minutes, ${action} with the status you saw.` : `A first open imports every asset and can take several minutes. If the editor is still not listed after ten minutes, run \`${cmd} editor --close\`, wait for absent, then \`${cmd} editor\` once. If the close is refused because the editor was opened outside Wheelchair, or it is still not listed ten minutes after reopening, ${action} with the status you saw.`);
      lines.push('Save your scenes and stop the game before closing or finishing. Leave Godot open between tasks. Close it before a headless import or export.');
    }
  }
  if (!wsl || (!unityProject && !unityTool)) return lines;
  const cmd = `node ${root}/viewer/app/wc.js win`;
  const restricted = sandboxed({ cli, codex_mode: codexMode });
  lines.push(copy ? `Unity: your project copy on Windows is \`${copy}\`.` : `Unity: run \`${cmd} info\` to get your project copy's Windows path (\`copy_windows\`); if it is null, wait and run it again.`);
  lines.push(`Check \`${cmd} editor --status\` first. If absent, ${restricted ? (role === 'worker' ? 'ask your starter to launch Unity, naming your session and the reason' : role === 'verifier' ? 'report COULD NOT TRY with the reason if launch is needed' : 'report that launch is blocked by the sandbox') : `run \`${cmd} editor\` to launch or reuse it`}. If starting, wait; poll with backoff through normal startup. Never relaunch on timeout.`);
  if (unityTool) lines.push('Before any other Unity MCP call, list connected Unity instances, select the one whose project path is your exact copy, and verify the selection. Do not use Unity tools until it appears; never act on another instance.');
  lines.push(`If still disconnected after ten minutes, ${role === 'worker' ? 'ask your starter for help with the observed state and pause' : role === 'verifier' ? 'return COULD NOT TRY with the observed state' : 'report the delay and observed state and stop polling'}. Keep Unity open between tasks.`);
  if (restricted) {
    lines.push(`Prefer connected tests when supported. A mandatory batch-only test is blocked by the sandbox: ${role === 'verifier' ? 'report COULD NOT TRY' : 'report the blocked test'} and leave Unity open.`);
  } else {
    const executable = version && unityExists ? `C:\\Program Files\\Unity\\Hub\\Editor\\${version}\\Editor\\Unity.exe` : '<Unity.exe>';
    const project = copy || '<copy_windows from win info>';
    lines.push(`Prefer connected tests when supported. Before a mandatory batch-only test, confirm you are permitted to run it; if not, ${role === 'verifier' ? 'report COULD NOT TRY' : 'report the blocked test'} and leave Unity open. Otherwise request a normal quit with \`${cmd} editor --close\`, wait for \`${cmd} editor --status\` to say absent, then run \`${cmd} run -- "${executable}" -batchmode -runTests -projectPath "${project}" -testResults "${project}\\Logs\\wheelchair-results.xml"\`. Read results through \`copy_linux\` from \`${cmd} info\` (\`Logs/\` is ignored). If a first import would outlast the run limit, use \`${cmd} start\` with the same batch arguments and poll \`${cmd} status\`.`);
  }
  return lines;
}
module.exports = { promptLines };
