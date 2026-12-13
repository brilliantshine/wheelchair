'use strict';

// Loaded only by the isolated delivery integration server.
const fs = require('node:fs');
const { executionAsyncResource } = require('node:async_hooks');
const { Hub } = require('../../app/hub.js');
const original = Hub.prototype.retryQueues;
let started = false;
const record = kind => fs.appendFileSync(process.env.WC_DELIVERY_TRACE, JSON.stringify({ kind, at: Date.now() }) + '\n');
Hub.prototype.retryQueues = async function () {
  // Roster recovery can call retryQueues directly. Count only queue timer starts.
  if (executionAsyncResource() !== this.queueRetryTimer) return original.call(this);
  record('tick');
  if (!started) {
    started = true;
    let entered;
    const acquired = new Promise(resolve => { entered = resolve; });
    const holding = this.withThread(process.env.WC_DELIVERY_THREAD, async () => {
      record('lock-entered');
      entered();
      const deadline = performance.now() + 30_000;
      while (!fs.existsSync(process.env.WC_DELIVERY_RELEASE)) {
        if (performance.now() >= deadline) {
          record('lock-expired');
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      record('lock-released');
    });
    await Promise.race([acquired, holding]);
  }
  return original.call(this);
};
