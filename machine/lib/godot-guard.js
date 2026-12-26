'use strict';
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { detectWsl } = require('./win-env');

function messages(wsl) {
  const cmd = `node ${path.resolve(__dirname, '../../viewer/app/wc.js')} win`;
  return {
    close: wsl ? `Close Godot with \`${cmd} editor --close\` (if that is refused, ask your starter); this command would drop unsaved work.` : 'Ask the user to close Godot.',
    session: wsl ? `Pass your own copy's session_id. Run \`${cmd} editor --status\`; if it is absent, run \`${cmd} editor\`; then find the session whose project_path is its project_windows with session_manage op list.` : "Pass your own copy's session_id; find it with session_manage op list.",
    custom: 'Use custom_manage with op invoke and your own copy\'s session_id.',
    resource: 'Use session_manage op list instead of this resource.',
    batch: 'Send individual requests instead of a JSON-RPC array.'
  };
}
function refusal(msg, words) {
  if (!msg || typeof msg !== 'object') return null;
  if (msg.method === 'resources/read' && msg.params?.uri !== 'godot://sessions') return { error: words.resource };
  if (msg.method !== 'tools/call') return null;
  const name = msg.params?.name, args = msg.params?.arguments || {};
  if (name === 'session_activate' || name === 'client_manage') return { tool: words.session };
  if (name === 'editor_manage' && args.op === 'quit') return { tool: words.close };
  if (name === 'batch_execute') {
    let commands = args.commands;
    if (typeof commands === 'string') { try { commands = JSON.parse(commands); } catch { commands = null; } }
    if (!Array.isArray(commands)) return { tool: `Pass commands as a list. ${words.session}` };
    if (commands.some(item => item?.command === 'quit_editor')) return { tool: words.close };
  }
  if (typeof name === 'string' && name.startsWith('custom_') && name !== 'custom_manage') return { tool: words.custom };
  if (name !== 'session_manage' && (typeof args.session_id !== 'string' || !args.session_id.trim())) return { tool: words.session };
  return null;
}
module.exports = { messages, refusal };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv[0] !== '--' || !argv[1]) { console.error('Usage: node godot-guard.js -- <command> <args...>'); process.exit(2); }
  const env = { ...process.env }; delete env.WHEELCHAIR_SESSION_TOKEN;
  const words = messages(detectWsl().wsl);
  let child, stopping = false, startFailed = false;
  try { child = spawn(argv[1], argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'], env }); }
  catch (err) { console.error(`Cannot start Godot tool: ${err.message}`); process.exit(1); }
  child.stdin.on('error', () => {});
  child.on('error', err => { startFailed = true; console.error(`Cannot start Godot tool: ${err.message}`); });
  child.stdout.pipe(process.stdout, { end: false });
  child.on('close', (code, signal) => { process.stdin.destroy(); process.exitCode = startFailed ? 1 : signal ? 128 + (os.constants.signals[signal] || 0) : (code ?? 1); });
  function stopTool() {
    return new Promise(resolve => {
      if (!child || child.exitCode !== null || child.signalCode !== null || startFailed) return resolve();
      let done = false, timer;
      const end = () => { if (done) return; done = true; clearTimeout(timer); resolve(); };
      child.once('exit', end);
      child.stdin.end();
      timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} timer = setTimeout(end, 1000); }, 3000); }, 2000);
    });
  }
  function shutdown() { if (stopping) return; stopping = true; process.stdin.pause(); stopTool(); }
  for (const signal of ['SIGHUP', 'SIGTERM', 'SIGINT']) process.on(signal, shutdown);
  process.stdin.on('error', shutdown);
  process.stdout.on('error', shutdown);
  function reply(msg, why) {
    if (!msg || typeof msg !== 'object' || !Object.hasOwn(msg, 'id')) return;
    const response = why.tool ? { jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: why.tool }] } } : { jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: why.error } };
    process.stdout.write(JSON.stringify(response) + '\n');
  }
  let pending = Buffer.alloc(0);
  function line(bytes) {
    let msg;
    try { msg = JSON.parse(bytes.toString('utf8')); } catch { console.error('Godot guard: unparseable input line'); return; }
    if (Array.isArray(msg)) { for (const item of msg) if (item && typeof item.method === 'string') reply(item, { error: words.batch }); return; }
    const why = refusal(msg, words);
    if (why) return reply(msg, why);
    if (!child.stdin.destroyed) child.stdin.write(bytes);
  }
  process.stdin.on('data', chunk => {
    pending = Buffer.concat([pending, chunk]);
    let end;
    while ((end = pending.indexOf(10)) !== -1) { line(pending.subarray(0, end + 1)); pending = pending.subarray(end + 1); }
  });
  process.stdin.on('end', () => { if (pending.length) line(pending); shutdown(); });
}
