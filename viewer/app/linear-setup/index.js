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
    this.upkeepQueue = new Map();
    this.creations = require('./creations').bind(this);
    this.hub.linear.onSettled('linear-card:', () => require('./creations').kick(this));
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
    return { item, key: item.key, entry, linear, identity, on, hold, signedOut };
  }

  async start(input) {
    const { key } = await this.hub.linearBoard.project(input);
    await this.refresh(key);
    const context = await this.context(input);
    if (context.hold) throw appError(409, upkeep.HOLD[context.hold]);
    if (!context.on) throw appError(409, upkeep.HOLD['linear-off']);
    const listing = await items.list(this, input, context.entry);
    const now = new Date(this.hub.now()).toISOString();
    const job = { id: crypto.randomUUID(), workspace_id: context.identity.workspace.id, person: context.identity.person,
      follow: context.entry.follow, state: 'comparing', reason: null, waiting: null, rev: 1,
      already_linked: listing.already_linked, new_items: 0, active_issues: null,
      wake: { sent_at: null, saved_at: null, attempts: 0, problem: null }, labels: [], rows: listing.rows,
      created_at: now, approved_at: null, finished_at: null };
    await this.store.change(context.key, current => {
      if (current && (current.state === 'running' || current.state === 'paused' && current.approved_at)) throw appError(409, 'This setup is already running or paused.');
      if (!listing.rows.length) { const error = appError(409, 'Every board item already has an issue.'); error.code = 'nothing-to-list'; throw error; }
      return { job };
    });
    await require('./notice').changed(this, context.key);
    await wake.started(this, context.key);
    return job;
  }

  async turnedOn(input) {
    const context = await this.context(input);
    const job = await this.store.get(context.key);
    if (job && !upkeep.scopeChanged(job, context)) return;
    try { await this.start(input); }
    catch (error) { if (error.code !== 'nothing-to-list') throw error; }
  }

  refresh(key, options) { return upkeep.refresh(this, key, options); }
  tick() {
    if (this.closed || this.ticking) return this.ticking;
    const run = upkeep.tick(this).finally(() => { if (this.ticking === run) this.ticking = null; });
    this.ticking = run;
    return run;
  }
  view(input) { return require('./view').view(this, input); }
  issues(input) { return require('./issues').issues(this, input); }
  items(input) { return require('./view').items(this, input); }
  saveRow(input) { return require('./edits').saveRow(this, input); }
  saveProposals(input) { return require('./edits').saveProposals(this, input); }
  setLabel(input) { return require('./edits').setLabel(this, input); }
  approve(input) { return require('./states').approve(this, input); }
  pause(input) { return require('./states').pause(this, input); }
  resume(input) { return require('./states').resume(this, input); }
  compareNew(input) { return require('./states').compareNew(this, input); }
  async close() {
    this.closed = true;
    await require('./runner').close(this);
    await require('./creations').close(this);
    if (this.ticking) await this.ticking;
    await Promise.allSettled(this.wakeRunning?.values() || []);
    await Promise.allSettled([...this.upkeepQueue.values()].map(({ run }) => run));
    await Promise.allSettled(this.countRunning.values());
  }
}
module.exports = { LinearSetup };
