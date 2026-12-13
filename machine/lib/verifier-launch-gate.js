'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function gatePath(stateDir, session) {
  const report = session.comparison_report;
  const identity = [
    session.thread_id, session.name, session.attempt_id, session.session_instance,
    session.comparison_instance, session.comparison_build.run_id, session.comparison_build.approval_id,
    report.round_id, report.slot, report.pass, report.revision,
  ];
  const key = crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return path.join(stateDir, 'verifier-launch-gates', key);
}

function readGate(file) {
  let state;
  try { state = fs.readFileSync(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (state !== 'admitted' && state !== 'retired') throw new Error('invalid verifier launch fence');
  return state;
}

// The process inside tmux and the retirement request race for one immutable
// record. Only the process that admits the launch may enter the verifier.
function claimGate(file, state) {
  if (state !== 'admitted' && state !== 'retired') throw new Error('invalid verifier launch state');
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `.gate-${crypto.randomUUID()}`);
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, state);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    try { fs.linkSync(temporary, file); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      return { state: readGate(file), claimed: false };
    }
    const dir = fs.openSync(directory, 'r');
    try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
    return { state, claimed: true };
  } finally { fs.rmSync(temporary, { force: true }); }
}

if (require.main === module) {
  try {
    const file = process.argv[2];
    if (process.argv.length !== 3 || !path.isAbsolute(file)) process.exitCode = 1;
    else if (!claimGate(file, 'admitted').claimed) process.exitCode = 1;
  } catch {
    process.exitCode = 1;
  }
}

module.exports = { gatePath, readGate, claimGate };
