'use strict';
const connectors = require('../../connectors');
const sandboxed = session => { const m = connectors.manifest(session.cli); return !!(m?.capabilities.sandbox && connectors.machine(m.cli).sandboxed(session)); };

function promptLines({ health, wsl, loaded, mcp, copy, cli, codexMode, unityProject, role, root, version, unityExists }) {
  const lines = [];
  if (health?.ok === false) lines.push(`Windows bridge: not working on this machine (${health.reason}). Don't rely on \`wc.js win\` until the user fixes it.`);
  const unityTool = loaded.some(entry => entry.unity === true || (entry.windows && mcp?.servers?.[entry.name]?.args?.includes('mcp-for-unity')));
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
