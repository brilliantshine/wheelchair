'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

const version = 1;
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validId = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,160}$/.test(value);

function identity({ name, instance, generation }) {
  if (!validId(name) || !validId(instance) || !Number.isSafeInteger(generation) || generation < 1) throw Error('invalid launch identity');
  return { version, name, instance, generation };
}

// A single writer per launch. A reservation without a subsequent disposition is
// uncertain even when the provider never returned a request ID.
class Journal {
  constructor(directory, launch) {
    this.identity = identity(launch);
    this.file = path.join(directory, 'events.jsonl');
    this.fd = fs.openSync(this.file, 'wx', 0o600);
    this.seq = this.ack = 0;
    this.receipts = new Map();
    this.pending = [];
    this.failed = false;
  }

  append(type, details = {}) {
    if (this.failed) throw Error('journal unavailable');
    if (this.pending.length >= 4096 && !['fault', 'stopped', 'exit_unconfirmed'].includes(type)) {
      throw Error('journal backpressure');
    }
    const event = { ...details, ...this.identity, type, seq: this.seq + 1, at: new Date().toISOString() };
    try {
      fs.writeFileSync(this.fd, JSON.stringify(event) + '\n');
      fs.fsyncSync(this.fd);
    } catch (error) {
      this.failed = true;
      throw error;
    }
    this.seq++;
    // Keep a redacted summary even after the machine acknowledges this event.
    this.lastEvent = { type: event.type, at: event.at };
    this.pending.push(event);
    if (event.submit && event.outcome) this.receipts.set(event.submit, event);
    return event;
  }

  acknowledge(seq) {
    if (!Number.isSafeInteger(seq) || seq < this.ack || seq > this.seq) throw Error('invalid acknowledgement');
    this.ack = seq;
    this.pending = this.pending.filter(event => event.seq > seq);
    return { ack: seq };
  }

  replay(after) {
    if (!Number.isSafeInteger(after) || after < this.ack || after > this.seq) throw Error('invalid cursor');
    return { events: this.pending.slice(after - this.ack, after - this.ack + 64), latest: this.seq };
  }

  close() { fs.closeSync(this.fd); }
}

function recover(directory, launch) {
  const expected = identity(launch);
  const data = fs.readFileSync(path.join(directory, 'events.jsonl'), 'utf8');
  const lines = data.split('\n');
  const truncated = Boolean(lines.pop());
  const receipts = new Map();
  const events = lines.map((line, i) => {
    const event = JSON.parse(line);
    if (event.seq !== i + 1 || Object.keys(expected).some(key => event[key] !== expected[key])) throw Error('invalid journal');
    if (event.submit && event.outcome) receipts.set(event.submit, event);
    return event;
  });
  return { events, receipts, truncated, process: !truncated && events.at(-1)?.type === 'stopped' ? 'stopped' : 'unknown' };
}

module.exports = { Journal, identity, version, digest, validId, recover };
