'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

function run() {
  const viewerDir = path.resolve(__dirname, '../viewer');
  const localBin = path.join(viewerDir, 'node_modules', '.bin', 'playwright');
  const playwrightBin = fs.existsSync(localBin) ? localBin : 'playwright';
  const reporterPath = path.join(__dirname, 'browser-active-reporter.js');
  const playwrightArgs = ['test', `--reporter=list,${reporterPath}`, ...process.argv.slice(2)];

  const supervised = Boolean(
    process.env.WHEELCHAIR_SUPERVISED_REGISTRY &&
    process.env.WHEELCHAIR_SUPERVISED_LABEL === 'viewer-browser'
  );
  const cmd = supervised ? playwrightBin : process.execPath;
  const cmdArgs = supervised
    ? playwrightArgs
    : [
        path.join(__dirname, 'supervised-run.js'),
        '--timeout-ms',
        '3600000',
        '--label',
        'viewer-browser',
        '--owner-pid',
        String(process.ppid),
        '--',
        playwrightBin,
        ...playwrightArgs,
      ];

  const child = spawn(cmd, cmdArgs, { cwd: viewerDir, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      try { child.kill(signal); } catch {}
    });
  }
  child.on('error', err => {
    console.error(`viewer-browser-run: ${err.message}`);
    process.exit(1);
  });
  child.on('close', (code, signal) => {
    if (signal) process.exit(1);
    process.exit(code ?? 1);
  });
}

if (require.main === module) run();
