'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { atomicWrite, readJson } = require('../state');

const UPLOAD_WINDOW = 60000;
const hash = value => createHash('sha256').update(value).digest('hex');
function uploadBinding(input, body, scope) {
  return { ...scope, issueId: input.issueId, assigneeId: input.assigneeId, sha256: hash(body) };
}

class UploadPlans {
  constructor(dir, now) {
    this.dir = dir;
    this.now = now;
    this.nextSweep = 0;
  }
  file(assetUrl) { return path.join(this.dir, hash(assetUrl) + '.json'); }
  read(assetUrl) { return readJson(this.file(assetUrl), null); }
  async save(plan) { await atomicWrite(this.file(plan.assetUrl), JSON.stringify(plan)); }
  async remove(assetUrl) { await this.unlink(this.file(assetUrl)); }
  async unlink(file) { await fs.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  async sweep({ startup = false } = {}) {
    const now = this.now();
    if (now < this.nextSweep) return;
    const names = await fs.readdir(this.dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    for (const name of names) {
      const file = path.join(this.dir, name);
      // No upload can be writing here until workspace initialization completes.
      if (startup && /^\.[a-f0-9]{64}\.json\.[a-f0-9-]{36}\.tmp$/.test(name)) await this.unlink(file);
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const plan = await readJson(file, null).catch(error => { if (error instanceof SyntaxError) return null; throw error; });
      if (!Number.isFinite(plan?.expiresAt) || plan.expiresAt <= now) await this.unlink(file);
    }
    this.nextSweep = now + UPLOAD_WINDOW;
  }
}
module.exports = { UploadPlans, UPLOAD_WINDOW, uploadBinding };
