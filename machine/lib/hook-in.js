'use strict';
const bridgeStartedAt = new Date().toISOString();
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const connectors = require('../../connectors');
const [state, token, cli, argSession, ...args] = process.argv.slice(2);
const hook = connectors.manifest(cli)?.hook;
if (!hook) process.exit(64);
if (hook.structuredStop && args.length === 1 && args[0] === '--structured-stop') {
  try {
    const raw = JSON.parse(fs.readFileSync(0, 'utf8'));
    const generation = Number(process.env.WHEELCHAIR_PANE_GENERATION);
    const account = process.env.WHEELCHAIR_ACCOUNT || null;
    const origin = { account, generation: Number.isInteger(generation) && generation > 0 ? generation : null };
    const directory = path.join(state, 'spool', 'structured-hooks');
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const filename = `${String(Date.now()).padStart(15, '0')}-${require('node:crypto').randomUUID()}.json`;
    const temporary = path.join(directory, `.${filename}.tmp`);
    fs.writeFileSync(temporary, JSON.stringify({ session: argSession, origin, payload: raw }) + '\n', { mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, path.join(directory, filename));
  } catch {
    // Record only a fixed diagnostic, never input, paths, or credentials.
    try {
      const directory = path.join(state, 'spool');
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      fs.appendFileSync(path.join(directory, 'structured-hook-errors.log'), 'structured Stop intake failed\n', { mode: 0o600 });
    } catch { /* Diagnostics cannot delay or fail a hook. */ }
  }
  process.exit(0);
}
const session = argSession || (hook.sessionFromEnv ? process.env.WHEELCHAIR_SESSION_NAME : '');
if (!session) process.exit(hook.sessionFromEnv ? 0 : 1);
// Shell command substitution removes trailing newlines from stdin.
const payload = hook.payload === 'stdin' ? fs.readFileSync(0, 'utf8').replace(/\n+$/, '') : (args.length ? args[args.length - 1] : session);
const result = spawnSync(process.execPath, [path.join(__dirname, 'hook-post.js'), state, token, cli, session], {
  input: payload,
  env: { ...process.env, WHEELCHAIR_BRIDGE_STARTED_AT: bridgeStartedAt },
  stdio: ['pipe', 'inherit', 'inherit'],
});
process.exit(result.status ?? 1);
