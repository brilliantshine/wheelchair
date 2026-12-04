'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CAP = 6;

function chooseWorkers({ full, others, cpus }) {
  if (!full) return 2;
  const top = Math.min(CAP, Math.floor(cpus / 2));
  return Math.max(2, Math.floor(top / (others + 1)));
}

function liveOthers(dir, selfPid) {
  fs.mkdirSync(dir, { recursive: true });
  let count = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!/^[1-9]\d*$/.test(name)) continue;
    const pid = Number(name);
    if (!Number.isSafeInteger(pid) || pid === selfPid) continue;
    try {
      process.kill(pid, 0);
      count++;
    } catch (error) {
      if (error.code === 'ESRCH') {
        try { fs.unlinkSync(path.join(dir, name)); } catch (unlinkError) {
          if (unlinkError.code !== 'ENOENT') throw unlinkError;
        }
      } else if (error.code === 'EPERM') count++;
      else throw error;
    }
  }
  return count;
}

function register(dir, pid) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, String(pid)), '');
}

function unregister(dir, pid) {
  try { fs.unlinkSync(path.join(dir, String(pid))); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function workersDir() {
  if (process.env.WHEELCHAIR_BROWSER_WORKERS_DIR)
    return path.resolve(process.env.WHEELCHAIR_BROWSER_WORKERS_DIR);
  if (process.platform === 'win32') return path.join(os.tmpdir(), 'wheelchair-browser-tests');
  const name = typeof process.getuid === 'function'
    ? 'wheelchair-browser-tests-' + process.getuid() : 'wheelchair-browser-tests';
  return path.join('/tmp', name);
}

function decide() {
  const full = process.env.WHEELCHAIR_FULL_RUN === '1';
  // A run that is not full always takes 2, even if it inherits a full run's decision.
  if (!full) return chooseWorkers({ full, others: 0, cpus: os.cpus().length });
  if (process.env.WHEELCHAIR_BROWSER_WORKERS !== undefined)
    return Number(process.env.WHEELCHAIR_BROWSER_WORKERS);
  const dir = workersDir();
  let workers = 2;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || (process.platform !== 'win32' &&
        typeof process.getuid === 'function' && stat.uid !== process.getuid()))
      throw new Error('Unsafe browser worker directory');
    const others = liveOthers(dir, process.pid);
    // Sharing remains a fallback without flock or with per-run lock overrides.
    workers = chooseWorkers({ full, others, cpus: os.cpus().length });
    register(dir, process.pid);
    process.on('exit', () => { try { unregister(dir, process.pid); } catch {} });
  } catch {
    workers = 2;
  }
  process.env.WHEELCHAIR_BROWSER_WORKERS = String(workers);
  return workers;
}

module.exports = { chooseWorkers, liveOthers, register, unregister, workersDir, decide };
