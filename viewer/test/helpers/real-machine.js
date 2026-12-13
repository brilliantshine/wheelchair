'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../../../machine/service.js');
const { freePort, makeDir, startServer } = require('./server.js');

async function setupRealMachine({ machineOptions, machineConfig, beforeViewerStart } = {}) {
  const root = await makeDir('real-machine-');
  const state = path.join(root, 'machine');
  const hubState = path.join(root, 'hub');
  const bin = path.join(root, 'bin');
  const home = path.join(root, 'home');
  const project = path.join(root, 'project');
  const origin = path.join(root, 'origin.git');
  await Promise.all([state, hubState, bin, home, project].map(dir => fs.mkdir(dir, { recursive: true })));
  const git = (...args) => execFileSync('git', args, { stdio: 'ignore' });
  git('init', '--bare', '--initial-branch=main', origin);
  git('init', '--initial-branch=main', project);
  git('-C', project, 'config', 'user.name', 'Integration test');
  git('-C', project, 'config', 'user.email', 'integration@example.test');
  await fs.writeFile(path.join(project, 'README'), 'test\n');
  git('-C', project, 'add', 'README');
  git('-C', project, 'commit', '-m', 'initial');
  git('-C', project, 'remote', 'add', 'origin', origin);
  git('-C', project, 'push', '-u', 'origin', 'main');
  const script = `#!/bin/sh
case "$(basename "$0"):$1" in
  systemd-run:*) exit 1 ;;
  tmux:capture-pane) printf 'auto mode on\\n❯ Try anything\\n' ;;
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
    await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secretFile, host: '127.0.0.1', port, ...machineConfig }));
    instance = new MachineService({ stateDir: state, host: '127.0.0.1', port, ...machineOptions });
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
          instance.server.closeAllConnections();
          await new Promise(resolve => instance.server.close(resolve));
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
