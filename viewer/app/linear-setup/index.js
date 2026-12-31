'use strict';

const crypto = require('node:crypto');
const { appError } = require('../state');
const { Store } = require('./store');
const items = require('./items');
const upkeep = require('./upkeep');
const wake = require('./wake');

class LinearSetup {
  constructor(hub) {
    this.hub = hub;
    this.store = new Store(hub);
    this.ticking = null;
    this.closed = false;
    this.counts = new Map();
    this.countRunning = new Map();
  }

  async context(input) {
    const board = this.hub.linearBoard;
    const item = await board.project(input);
    const entry = await board.store.get(item.key);
    const linear = await board.handle(item);
    const identity = linear?.identity() || null;
    const status = linear?.status().state;
    const on = await board.on(item, entry);
    const signedOut = !identity || ['ended', 'signing-out'].includes(status);
    const hold = !entry?.on ? 'linear-off' : signedOut ? 'signed-out' : !on && identity.workspace.id === entry.workspace_id ? 'linear-off' : null;
    return { item, key: item.key, entry, linear, identity, on, hold };
  }

  async start(input) {
    const context = await this.context(input);
    if (context.hold === 'linear-off') throw appError(409, 'Turn Linear on for this project first.');
    if (context.hold === 'signed-out') throw appError(409, 'Sign in to Linear again first.');
    if (!context.on) throw appError(409, 'Turn Linear on for this project first.');
    const listing = await items.list(this, input);
    const now = new Date(this.hub.now()).toISOString();
    const job = { id: crypto.randomUUID(), workspace_id: context.identity.workspace.id, person: context.identity.person,
      follow: context.entry.follow, state: 'comparing', reason: null, waiting: null, rev: 1,
      already_linked: listing.already_linked, new_items: 0, active_issues: null,
      wake: { sent_at: null, attempts: 0, problem: null }, labels: [], rows: listing.rows,
      created_at: now, approved_at: null, finished_at: null };
    await this.store.change(context.key, current => {
      if (current && (current.state === 'running' || current.state === 'paused' && current.approved_at)) throw appError(409, 'This setup is already running or paused.');
      if (!listing.rows.length) throw appError(409, 'Every board item already has an issue.');
      return { job };
    });
    await wake.started(this, context.key);
    return job;
  }

  async turnedOn(input) {
    const context = await this.context(input);
    const job = await this.store.get(context.key);
    if (job && job.workspace_id === context.identity?.workspace.id && job.follow?.kind === context.entry?.follow?.kind && job.follow?.id === context.entry?.follow?.id) return;
    try { await this.start(input); }
    catch (error) { if (error.status !== 409 || error.message !== 'Every board item already has an issue.') throw error; }
  }

  refresh(key) { return upkeep.refresh(this, key); }
  tick() {
    if (this.closed || this.ticking) return this.ticking;
    const run = upkeep.tick(this).finally(() => { if (this.ticking === run) this.ticking = null; });
    this.ticking = run;
    return run;
  }
  view(input) { return require('./view').view(this, input); }
  async close() {
    this.closed = true;
    require('./runner').close();
    if (this.ticking) await this.ticking;
    await Promise.allSettled(this.countRunning.values());
  }
}
module.exports = { LinearSetup };
