'use strict';

const os = require('node:os');

function chooseConcurrency({ cpus, override, full = false }) {
  if (/^[1-9]\d*$/.test(override || '')) return Number(override);
  return Math.min(6, Math.max(2, Math.floor(cpus / (full ? 2 : 3))));
}

function decide() {
  return chooseConcurrency({
    cpus: os.cpus().length,
    override: process.env.WHEELCHAIR_NODE_CONCURRENCY,
    full: process.env.WHEELCHAIR_FULL_RUN === '1',
  });
}

if (require.main === module) console.log(decide());
module.exports = { chooseConcurrency, decide };
