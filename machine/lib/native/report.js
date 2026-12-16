'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { digest } = require('./journal');

const roles = ['reviewer', 'researcher', 'verifier'];
const file = (directory, hash) => path.join(directory, hash + '.report');

// A report survives a machine restart between settlement and durable spooling.
// Only its launch-bound digest enters the journal and the runner replay socket.
function save(directory, launch, turn, text) {
  if (!text || Buffer.byteLength(text) > 256 * 1024) return null;
  const hash = digest([launch, turn, text]);
  fs.writeFileSync(file(directory, hash), text, { mode: 0o600, flag: 'wx', flush: true });
  const fd = fs.openSync(directory, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return hash;
}

function read(handle, row) {
  if (!/^[a-f0-9]{64}$/.test(row.report) || row.status !== 'completed') throw Error('invalid native report');
  const text = fs.readFileSync(file(handle.directory, row.report), 'utf8');
  if (digest([handle.launch, row.turn, text]) !== row.report) throw Error('native report changed');
  return text;
}

module.exports = { roles, save, read };
