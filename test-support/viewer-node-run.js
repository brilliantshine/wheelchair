'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { decide } = require('./node-concurrency');

const VALUE_FLAGS = new Set([
  '--test-name-pattern',
  '--test-skip-pattern',
  '--test-reporter',
  '--test-reporter-destination',
  '--test-concurrency',
  '--test-shard',
  '--test-timeout',
  '--require',
  '-r',
  '--import',
  '--loader',
  '--conditions',
  '-C',
]);

function hasExplicitFiles(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return i + 1 < args.length;
    if (arg.startsWith('-')) {
      if (!arg.includes('=') && VALUE_FLAGS.has(arg)) i++;
      continue;
    }
    return true;
  }
  return false;
}

function hasConcurrencyFlag(args) {
  return args.some(arg => arg === '--test-concurrency' || arg.startsWith('--test-concurrency='));
}

function defaultTestFiles(viewerDir) {
  const testDir = path.join(viewerDir, 'test');
  return fs.readdirSync(testDir)
    .filter(name => name.endsWith('.test.js'))
    .sort()
    .map(name => path.join('test', name));
}

function run() {
  const viewerDir = path.resolve(__dirname, '../viewer');
  const args = process.argv.slice(2);
  const concurrencyArgs = hasConcurrencyFlag(args) ? [] : [`--test-concurrency=${decide()}`];
  const fileArgs = hasExplicitFiles(args) ? [] : defaultTestFiles(viewerDir);
  const nodeArgs = ['--test', ...concurrencyArgs, ...args, ...fileArgs];

  const supervised = Boolean(
    process.env.WHEELCHAIR_SUPERVISED_REGISTRY &&
    process.env.WHEELCHAIR_SUPERVISED_LABEL === 'viewer-node'
  );
  const cmdArgs = supervised
    ? nodeArgs
    : [
        path.join(__dirname, 'supervised-run.js'),
        '--timeout-ms',
        '900000',
        '--label',
        'viewer-node',
        '--owner-pid',
        String(process.ppid),
        '--',
        process.execPath,
        ...nodeArgs,
      ];

  const child = spawn(process.execPath, cmdArgs, { cwd: viewerDir, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      try { child.kill(signal); } catch {}
    });
  }
  child.on('error', err => {
    console.error(`viewer-node-run: ${err.message}`);
    process.exit(1);
  });
  child.on('close', (code, signal) => {
    if (signal) process.exit(1);
    process.exit(code ?? 1);
  });
}

if (require.main === module) run();
module.exports = { hasExplicitFiles, hasConcurrencyFlag, defaultTestFiles };
