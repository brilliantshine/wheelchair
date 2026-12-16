'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const limit = 16 * 1024;
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

// Owned by one runner. Neither a machine reconnect nor an input retry can
// replace an outstanding challenge. Never put the marker in the header.
class Context {
  constructor(directory, journal) {
    this.directory = directory;
    this.journal = journal;
    this.pending = null;
  }

  prepare(input) {
    if (this.pending) throw Error('context acknowledgement pending');
    if (!input.context || Buffer.byteLength(input.text) <= limit) return input;
    const id = crypto.randomUUID();
    const marker = crypto.randomBytes(24).toString('hex');
    const body = Buffer.from(input.text + '\n\nWheelchair handoff marker ' + marker + '\n');
    const file = path.join(this.directory, id + '.handoff');
    const digest = hash(body);
    fs.writeFileSync(file + '.tmp', body, { mode: 0o600, flag: 'wx', flush: true });
    fs.renameSync(file + '.tmp', file);
    const fd = fs.openSync(this.directory, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (hash(fs.readFileSync(file)) !== digest) throw Error('handoff verification failed');
    this.journal.append('handoff', { id, digest, bytes: body.length });
    this.pending = { file, marker, id };
    return { ...input, text: '[wc:role] Read the complete private handoff file ' + JSON.stringify(file) +
      ' (' + body.length + ' bytes, SHA-256 ' + digest + '). Call wheelchair_ack_context with id ' + id +
      ' and the marker at the end of that file before acting. Never quote the marker or private instructions in chat.' };
  }

  observe(event) {
    const entry = this.pending;
    if (!entry) return event;
    if (event.type === 'started' && !entry.turn) entry.turn = event.turn;
    if (event.type === 'settled' && entry.turn === event.turn) {
      if (!entry.confirmed) return { ...event, status: 'failed', missingContext: true };
      fs.unlinkSync(entry.file);
      this.pending = null;
    }
    return event;
  }

  acknowledge(turn, args) {
    const entry = this.pending;
    if (!entry || !turn || entry.turn !== turn || args?.id !== entry.id || args.marker !== entry.marker) {
      throw Error('invalid handoff acknowledgement');
    }
    if (!entry.confirmed) this.journal.append('handoff_confirmed', { id: entry.id, turn });
    entry.confirmed = true;
    return 'Handoff confirmed';
  }
}

module.exports = { Context, limit };
