'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../../../machine/service.js');
const { freePort, makeDir, startServer } = require('./server.js');

const git = (...args) => execFileSync('git', args, { stdio: 'ignore' });

// The project and its origin, built once per process and copied for each machine.
let template;
async function buildTemplate() {
  const root = await makeDir('real-machine-template-');
  const project = path.join(root, 'project');
  const origin = path.join(root, 'origin.git');
  git('init', '--bare', '--initial-branch=main', origin);
  git('init', '--initial-branch=main', project);
  git('-C', project, 'config', 'user.name', 'Integration test');
  git('-C', project, 'config', 'user.email', 'integration@example.test');
  await fs.writeFile(path.join(project, 'README'), 'test\n');
  git('-C', project, 'add', 'README');
  git('-C', project, 'commit', '-m', 'initial');
  git('-C', project, 'remote', 'add', 'origin', origin);
  git('-C', project, 'push', '-u', 'origin', 'main');
  return root;
}

// A machine service leaves its native agents running when it closes, so that a restart can find
// them again. A fixture has no next service, so it must stop them itself, or they outlive the test.
async function stopAgents(instance) {
  const deadline = Date.now() + 10000;
  for (const owner of instance.nativeOwners.owners.values()) {
    while (!await instance.nativeOwners.stop(owner.launch)) {
      if (Date.now() > deadline) throw Error(`fixture agent ${owner.launch.name} did not stop`);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
}

async function setupRealMachine({ machineOptions, machineConfig, beforeViewerStart, installedDefault = false } = {}) {
  const root = await makeDir('real-machine-');
  const state = path.join(root, 'machine');
  const hubState = path.join(root, 'hub');
  const bin = path.join(root, 'bin');
  const home = path.join(root, 'home');
  const project = path.join(root, 'project');
  const origin = path.join(root, 'origin.git');
  await Promise.all([state, hubState, bin, home].map(dir => fs.mkdir(dir, { recursive: true })));
  const source = await (template ||= buildTemplate());
  await Promise.all([['project', project], ['origin.git', origin]].map(([name, target]) => fs.cp(path.join(source, name), target, { recursive: true })));
  git('-C', project, 'remote', 'set-url', 'origin', origin);
  // The copied files are new to the index.
  git('-C', project, 'update-index', '--refresh');
  const panePrefix = path.join(root, 'tmux-pane-');
  const bufPrefix = path.join(root, 'tmux-buf-');
  const tmuxSessions = path.join(root, 'tmux-sessions');
  await fs.mkdir(tmuxSessions);
  const script = `#!/bin/sh
parse_target() {
  t="default"
  prev=""
  for arg in "$@"; do
    if [ "$prev" = "-t" ]; then t="$arg"; break; fi
    prev="$arg"
  done
  t="\${t#=}"
  printf '%s' "\${t%%:*}"
}
missing_session() {
  for session in '${tmuxSessions}'/*; do
    if [ -d "$session" ]; then printf "can't find session: %s\\n" "$t" >&2; exit 1; fi
  done
  printf 'no server running on fixture\\n' >&2
  exit 1
}
case "$(basename "$0"):$1" in
  systemd-run:*) exit 1 ;;
  tmux:new-session)
    name=""
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-s" ]; then name="$arg"; break; fi
      prev="$arg"
    done
    [ -n "$name" ] || exit 1
    mkdir '${tmuxSessions}'/"$name" 2>/dev/null || exit 1 ;;
  tmux:list-sessions)
    found=0
    for session in '${tmuxSessions}'/*; do
      [ -d "$session" ] || continue
      found=1
      printf '%s\\n' "\${session##*/}"
    done
    if [ "$found" -eq 0 ]; then printf 'no server running on fixture\\n' >&2; exit 1; fi ;;
  tmux:has-session)
    t="$(parse_target "$@")"
    [ -d '${tmuxSessions}'/"$t" ] || missing_session ;;
  tmux:kill-session)
    t="$(parse_target "$@")"
    rmdir '${tmuxSessions}'/"$t" 2>/dev/null || missing_session ;;
  tmux:capture-pane)
    t="$(parse_target "$@")"
    if [ -f '${panePrefix}'"$t" ]; then cat '${panePrefix}'"$t"; else printf 'bypass permissions on\\n❯ \\n'; fi ;;
  tmux:load-buffer)
    buf="default"
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-b" ]; then buf="$arg"; break; fi
      prev="$arg"
    done
    cat > '${bufPrefix}'"$buf" ;;
  tmux:paste-buffer)
    buf="default"
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-b" ]; then buf="$arg"; break; fi
      prev="$arg"
    done
    t="$(parse_target "$@")"
    if [ -f '${bufPrefix}'"$buf" ]; then
      text="$(head -n 1 '${bufPrefix}'"$buf")"
      printf 'bypass permissions on\\n❯ %s\\n' "$text" > '${panePrefix}'"$t"
    fi ;;
  tmux:send-keys)
    for arg in "$@"; do
      if [ "$arg" = "Enter" ]; then
        t="$(parse_target "$@")"
        printf 'bypass permissions on\\n❯ \\n' > '${panePrefix}'"$t"
        break
      fi
    done ;;
  tmux:display-message)
    if [ "$5" = '#{session_name}\t#{pid}\t#{window_id}\t#{pane_id}\t#{pane_dead}' ]; then
      target=\${4#=}
      printf '%s\\t2468\\t@1\\t%%1\\t0\\n' "\${target%%:*}"
    fi ;;
  claude:--version) echo claude-test ;;
  claude:auth) echo '{"loggedIn":true}' ;;
esac
`;
  for (const name of ['tmux', 'systemctl', 'systemd-run', 'claude', 'agy']) await fs.writeFile(path.join(bin, name), script, { mode: 0o755 });
  const priorPath = process.env.PATH;
  const priorHome = process.env.HOME;
  process.env.HOME = home;
  process.env.PATH = `${bin}:${priorPath}`;
  let instance, server;
  try {
    const port = await freePort();
    const secret = 'integration-secret';
    const secretFile = path.join(root, 'secret');
    await fs.writeFile(secretFile, secret);
    if (typeof machineConfig === 'function') machineConfig = machineConfig({ project, root });
    if (typeof machineOptions === 'function') machineOptions = machineOptions({ project, root });
    const nativeOptions = Object.keys(machineOptions || {}).some(key => key.startsWith('native'));
    await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secretFile, host: '127.0.0.1', port, ...(!installedDefault && !nativeOptions ? { agent_transport: 'terminal' } : {}), ...machineConfig }));
    instance = new MachineService({ stateDir: state, host: '127.0.0.1', port, handoffSettleMs: 0, pasteLandTimeoutMs: 500, pasteStableMs: 0, pastePollMs: 10, ...machineOptions });
    await instance.listen();
    await fs.writeFile(path.join(hubState, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port, secret } }));
    const modelsCache = path.join(root, 'models-cache.json');
    await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
    const seeded = await beforeViewerStart?.({ state: hubState, instance, project, root });
    server = await startServer({ stateDir: hubState, env: { WHEELCHAIR_MODELS: path.join(root, 'models'), WHEELCHAIR_MODELS_CACHE: modelsCache, ...(seeded?.env || {}) } });
    return { server, state: hubState, machineState: state, instance, project, root, seeded, machine: { port, secret }, async close() {
      try { await server.stop(); } finally {
        try {
          while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()]);
          try { await stopAgents(instance); } finally {
            instance.server.closeAllConnections();
            await new Promise(resolve => instance.server.close(resolve));
          }
        } finally {
          process.env.PATH = priorPath;
          if (priorHome === undefined) delete process.env.HOME; else process.env.HOME = priorHome;
        }
      }
    } };
  } catch (error) {
    try {
      if (server) await server.stop();
      if (instance?.server?.listening) await new Promise(resolve => instance.server.close(resolve));
    } finally {
      process.env.PATH = priorPath;
      if (priorHome === undefined) delete process.env.HOME; else process.env.HOME = priorHome;
    }
    throw error;
  }
}

module.exports = { setupRealMachine };
