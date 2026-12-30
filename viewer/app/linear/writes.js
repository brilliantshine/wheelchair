'use strict';
const path = require('node:path');
const { atomicWrite, readJson } = require('../state');
const AGENT_LINE = 'Written by an agent in Wheelchair.';
function isAgentWritten(text) { return typeof text === 'string' && (text.trimEnd() === AGENT_LINE || text.trimEnd().endsWith(`\n\n${AGENT_LINE}`)); }
function withAgentLine(text) { return isAgentWritten(text) ? text : `${text || ''}${text ? '\n\n' : ''}${AGENT_LINE}`; }
class Writes {
  constructor(hub) { this.hub = hub; this.file = path.join(hub.stateDir, 'linear', 'writes.json'); this.entries = []; this.unreadable = false; this.queue = Promise.resolve(); this.sending = null; }
  async init() {
    try {
      const data = await readJson(this.file, null);
      if (data !== null && (!data || data.version !== 1 || !Array.isArray(data.entries) || data.entries.some(e => !e || typeof e.key !== 'string' || typeof e.id !== 'string' || typeof e.op !== 'string' || !e.owner || typeof e.owner.workspace_id !== 'string' || typeof e.owner.person_id !== 'string' || !['waiting', 'sending', 'uncertain', 'settled'].includes(e.status)))) throw new Error();
      this.entries = data?.entries || [];
    } catch { this.unreadable = true; }
  }
  exclusive(work) { const result = this.queue.then(work); this.queue = result.catch(() => {}); return result; }
  waiting(owner) { return this.entries.filter(e => e.status !== 'settled' && (!owner || e.owner.person_id === owner.person_id && e.owner.workspace_id === owner.workspace_id)).length; }
  belongsTo(owner) { return this.entries.every(e => e.status === 'settled' || e.owner.person_id === owner.person_id && e.owner.workspace_id === owner.workspace_id); }
  async idle(ms) { if (this.sending) await Promise.race([this.sending.catch(() => {}), new Promise(resolve => { const timer = setTimeout(resolve, ms); timer.unref?.(); })]); }
  async clearWaiting() {
    if (this.unreadable) { await this.hub.state.queued(this.file, () => require('node:fs/promises').unlink(this.file).catch(e => { if (e.code !== 'ENOENT') throw e; })); this.unreadable = false; return; }
    const entries = this.entries.filter(e => e.status === 'settled');
    if (entries.length !== this.entries.length) await this.hub.state.queued(this.file, () => atomicWrite(this.file, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`));
    this.entries = entries;
  }
}
module.exports = { Writes, AGENT_LINE, withAgentLine, isAgentWritten };
