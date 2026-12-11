'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Store only nonsecret evidence. A single atomic record binds challenge and completion.
class SignInGeneration {
  constructor(stateDir) {
    this.file = path.join(stateDir, 'agy-sign-in.json');
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; this.data = {}; }
    if (!this.data.generation) { this.data.generation = crypto.randomUUID(); this.save(); }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(this.data) + '\n', { mode: 0o600 });
    fs.renameSync(temp, this.file);
  }
  get generation() { return this.data.generation; }
  start() { this.data.attempt = { id: crypto.randomUUID(), prompted: false, completed: false }; this.save(); }
  challenge() { if (this.data.attempt && !this.data.attempt.prompted) { this.data.attempt.prompted = true; this.save(); } }
  observe(observation, completion = false) {
    let changed = false;
    if (observation === 'signed_out' && this.data.observation !== 'signed_out') {
      this.data.generation = crypto.randomUUID(); changed = true;
    }
    if (observation === 'signed_in' && completion && this.data.attempt?.prompted && !this.data.attempt.completed) {
      this.data.generation = crypto.randomUUID(); this.data.attempt.completed = true; changed = true;
    }
    if (observation === 'signed_in' || observation === 'signed_out') {
      if (this.data.observation !== observation) { this.data.observation = observation; changed = true; }
    }
    if (changed) this.save();
  }
}
module.exports = { SignInGeneration };
