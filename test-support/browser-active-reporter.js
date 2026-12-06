'use strict';

const fs = require('node:fs');
const path = require('node:path');

class BrowserActiveReporter {
  constructor() {
    this.registryDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY || '';
    this.registry = null;
    if (this.registryDir) {
      const regPath = path.join(__dirname, 'supervised-registry.js');
      if (fs.existsSync(regPath)) {
        this.registry = require(regPath);
      }
    }
    this.repoRoot = path.resolve(__dirname, '..');
    this.activeKeys = new Set();
  }

  _key(result) {
    const worker = result && Number.isInteger(result.workerIndex) ? result.workerIndex : 0;
    return `pw-${process.pid}-${worker}`;
  }

  _label(test) {
    const project = test && typeof test.parent?.project === 'function' ? test.parent.project()?.name : null;
    const rawFile = test && test.location && test.location.file ? String(test.location.file) : '';
    const spec = rawFile ? path.relative(this.repoRoot, rawFile) : (test?.title || 'unknown');
    return project ? `[${project}] ${spec}` : spec;
  }

  onTestBegin(test, result) {
    if (!this.registry || !this.registryDir) return;
    const key = this._key(result);
    this.activeKeys.add(key);
    try {
      this.registry.registerActiveFile(this.registryDir, this._label(test), process.pid, key);
    } catch {}
  }

  onTestEnd(_test, result) {
    if (!this.registry || !this.registryDir) return;
    const key = this._key(result);
    this.activeKeys.delete(key);
    try {
      this.registry.unregisterActiveFile(this.registryDir, key);
    } catch {}
  }

  onEnd() {
    if (!this.registry || !this.registryDir) return;
    for (const key of this.activeKeys) {
      try {
        this.registry.unregisterActiveFile(this.registryDir, key);
      } catch {}
    }
    this.activeKeys.clear();
  }
}

module.exports = BrowserActiveReporter;
