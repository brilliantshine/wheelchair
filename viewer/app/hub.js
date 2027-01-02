'use strict';

// Spec "State": the hub composes focused modules and owns no transient app state.
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { DEFAULT_STATE, State, appError } = require('./state.js');
const { ThreadWork } = require('./thread-work.js');
const { validate } = require('./card.js');
const { special } = require('./assistant.js');
const { currentLiveLead } = require('./lead-recipient.js');
const { MachineClient } = require('./machine-client.js');
const cards = require('./cards.js');
const chat = require('./chat.js');
const sessions = require('./sessions.js');
const threads = require('./threads.js');
const views = require('./views.js');
const handoff = require('./handoff.js');
const autoUpdate = require('./auto-update.js');
const { handle } = require('./routes.js');
const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');

class Hub {
  constructor({ stateDir = DEFAULT_STATE, root, codeVersion, reportTokens = null, registerPlan = null, registerGraph = null, graphCacheRoot = null, saveGraph = null, queueRetryInterval, quietGraceMs, quietEscalateMs, usagePollInterval, updateCheckInterval, now = Date.now, traceLogger = null, maxCacheEntries, maxCacheBytes, origins, linearTickInterval, linearBoardInterval } = {}) {
    this.reportTokens = reportTokens;
    this.settingsBootId = crypto.randomBytes(6).toString('hex');
    this.settingsRevs = { settings: 0, diagram: 0, shared_keys: 0, updates: 0, linear: 0 };
    this.usagePollInterval = usagePollInterval;
    this.updateCheckInterval = updateCheckInterval ?? Number(process.env.WHEELCHAIR_UPDATE_CHECK_MS ?? 3_600_000);
    this.now = now;
    this.traceLogger = traceLogger || createAsyncTraceLogger();
    this.transcripts = new Map();
    this.transcriptPending = new Map();
    this.root = root || path.resolve(__dirname, '..', '..');
    // The server supplies the commit it read at its own boot.  Direct Hub tests still read
    // their supplied root once, but a pull under a running viewer never changes this value.
    if (codeVersion !== undefined) this.codeVersion = codeVersion;
    else if (!root && process.env.WHEELCHAIR_CODE_VERSION !== undefined) this.codeVersion = process.env.WHEELCHAIR_CODE_VERSION;
    else {
      try { this.codeVersion = execFileSync('git', ['-C', this.root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { this.codeVersion = ''; }
    }
    // Given by viewer/server.js so a thread's plan joins the viewer's plan registry and its
    // MAP/IDEA/PLAN links open in the existing document page.
    this.registerPlan = registerPlan;
    // Graphs have their own registry: registering the containing plan does not authorize an
    // iframe to fetch the graph itself.
    this.registerGraph = registerGraph;
    this.graphCacheRoot = graphCacheRoot;
    this.saveGraph = saveGraph;
    this.state = new State(stateDir, now, { ...(maxCacheEntries !== undefined ? { maxCacheEntries } : {}), ...(maxCacheBytes !== undefined ? { maxCacheBytes } : {}) });
    this.threadWork = new ThreadWork();
    this.chatCache = require('./chat-cache.js').createChatCache();
    this.assistantNotices = require('./assistant-notices.js').createNoticeIndex();
    this.client = new MachineClient(this.state);
    this.consultations = new Map();
    this.reconcileScheduled = new Set();
    this.reconcileTimers = new Set();
    this.reconcilePromises = new Set();
    this.state.afterSettingsWrite = value => {
      require('./consultation.js').settingsChanged(this, value);
      this.linearComments.noteSettingsChanged();
      if (this.initialized) setImmediate(() => { if (!this.closed) require('./project-follow.js').reconcileAll(this).catch(() => {}); }).unref?.();
    };
    this.state.afterThreadWrite = (thread, meta) => {
      this.threadWork.apply(thread);
      require('./quota-pending.js').publish(this, thread);
      this.assistantNotices.onThreadWrite(thread);
      this.chatCache.invalidate(thread.id);
      require('./consultation.js').threadChanged(this, thread);
      require('./packages.js').afterThreadWrite(this, thread);
      require('./project-follow.js').afterThreadWrite(this, thread, meta);
      this.linearUpdates?.threadChanged(thread, meta?.previous);
      this.linearComments.noteThreadChanged(thread.id);
    };
    this.state.afterThreadDelete = id => {
      this.threadWork.remove(id);
      require('./quota-pending.js').unpublish(this, id);
      this.assistantNotices.onThreadDelete(id);
      this.chatCache.delete(id);
      require('./project-follow.js').onThreadDelete(this, id);
      this.linearComments.noteThreadChanged(id);
    };
    this.stateDir = this.state.dir;
    this.linear = new (require('./linear').Linear)(this, origins);
    this.linearBoardInterval = linearBoardInterval;
    this.linearBoard = new (require('./linear-board').LinearBoard)(this);
    this.linearHandoffs = new (require('./linear-handoffs').LinearHandoffs)(this);
    this.linearUpdates = new (require('./linear-updates').LinearUpdates)(this);
    this.linearSetup = new (require('./linear-setup').LinearSetup)(this);
    this.linearComments = new (require('./linear-comments').LinearComments)(this);
    this.linearBoard.onTurnedOn(input => this.linearSetup.turnedOn(input));
    this.linearBoard.onTurnedOff(async input => {
      const key = (await this.linearBoard.project(input)).key;
      await this.linearSetup.refresh(key);
      await this.linearComments.boardTurnedOff(key);
    });
    this.linearTickInterval = linearTickInterval ?? Number(process.env.WHEELCHAIR_LINEAR_TICK_MS ?? 10000);
    this.threadsDir = this.state.threadsDir;
    this.lastSeen = new Map();
    this.seenSaved = new Map();
    this.threadLocks = new Map();
    this.backgroundOps = new Set();
    this.queueRetryRuns = new Set();
    this.pollRuns = new Set();
    this.planningLaunches = new Set();
    this.projectLocks = new Map();
    this.projectDispatchLocks = new Map();
    this.removingProjects = new Set();
    this.runningHandoffOps = new Set();
    this.uploadsInFlight = new Map();
    this.handoffStatus = new Map();
    this.handoffStatusAt = new Map();
    this.handoffInspect = new Map();
    this.nameQueue = Promise.resolve();
    this.initialized = false;
    this.closed = false;
    this.remotePlanPromises = new Set();
    const configuredRetry = Number(queueRetryInterval ?? process.env.WHEELCHAIR_QUEUE_RETRY_MS ?? 5_000);
    this.queueRetryInterval = Number.isFinite(configuredRetry) && configuredRetry > 0 ? configuredRetry : 5_000;
    const grace = Number(quietGraceMs ?? process.env.WHEELCHAIR_QUIET_GRACE_MS ?? 30_000);
    const escalate = Number(quietEscalateMs ?? process.env.WHEELCHAIR_QUIET_ESCALATE_MS ?? 600_000);
    this.quietGraceMs = Number.isFinite(grace) && grace > 0 ? grace : 30_000;
    this.quietEscalateMs = Number.isFinite(escalate) && escalate > 0 ? escalate : 600_000;
  }

  settingsRevisions() {
    return Object.fromEntries(Object.entries(this.settingsRevs).map(([domain, seq]) => [domain, `${this.settingsBootId}:${seq}`]));
  }

  bumpSettingsRevision(domain = 'settings') {
    if (Object.hasOwn(this.settingsRevs, domain)) this.settingsRevs[domain]++;
    return `${this.settingsBootId}:${this.settingsRevs[domain]}`;
  }

  async init() {
    await this.state.init();
    this.linearComments.register();
    await this.linearComments.load();
    await this.linear.init();
    await this.linearComments.init();
    this.threadWork.beginSeed();
    const noticeSeedToken = this.assistantNotices.beginSeed();
    try {
      await this.state.sweepSessionBriefs({
        onThread: (thread) => {
          if (!this.threadWork.touchedDuringSeed.has(thread.id)) this.threadWork._applyRaw(thread);
          this.assistantNotices.seedThread(noticeSeedToken, thread);
        },
        shouldStop: () => this.closed,
      });
      if (!this.closed) this.assistantNotices.finishSeed(noticeSeedToken);
      else this.assistantNotices.abortSeed(noticeSeedToken);
    } finally {
      this.assistantNotices.abortSeed(noticeSeedToken);
      this.threadWork.finishSeed([]);
    }
    if (this.closed) return;
    // Saved pending quota fences launches before any waiting launch is admitted.
    await require('./quota-pending.js').restore(this);
    this.initialized = true;
    if (this.closed) return;
    await require('./background.js').sweep(this);
    await handoff.sweepFiles(this);
    for (const listed of await this.allThreads()) {
      const thread = structuredClone(listed);
      let changed = false;
      if (thread.imported) for (const session of thread.sessions || []) {
        if (session.role === 'lead' && session.live && session.status === 'starting' && !Object.hasOwn(session, 'first_message')) {
          session.live = false; session.status = 'ended'; session.ended_at = new Date().toISOString(); changed = true;
        }
      }
      if (changed) sessions.refreshProjectTools(thread);
      if (changed) await this.save(thread);
    }
    if (this.registerPlan) for (const thread of await this.allThreads()) {
      const worktree = require('./multi-repo.js').primaryRepo(thread).worktree;
      if (!thread.archived && thread.slug && worktree) {
        try { await this.registerPlan(path.join(worktree, 'docs', 'plans', thread.slug)); }
        catch (error) { console.error('Could not register plan:', error); }
      }
    }
    if (this.closed) return;
    await require('./auto-merge.js').reconcile(this);
    await require('./packages.js').reconcileAll(this, { startup: true });
    await require('./project-follow.js').reconcileAll(this, { startup: true });
    if (this.closed) return;
    require('./handoff-ops.js').startSweep(this);
    for (const [name, machine] of Object.entries(await this.state.machines())) {
      if (machine.last_seen) this.lastSeen.set(name, machine.last_seen);
    }
    const existing = (await this.allThreads()).filter((t) => !t.archived && !t.lead_name && t.sessions?.some((s) => s.role === 'lead')).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
    for (const thread of existing) await this.saveWithLeadName(structuredClone(thread));
    if (this.closed) return;
    // Do not overlap a timer's work: its promise is the shutdown barrier.
    const launch = (field, work) => {
      if (this.closed || this[field]) return;
      const promise = Promise.resolve().then(work).catch(() => {}).finally(() => { if (this[field] === promise) this[field] = null; });
      this[field] = promise;
    };
    this.asideTimer = setInterval(() => {
      if (this.closed) return;
      launch('asidePromise', () => Promise.allSettled([
        ...this.threadWork.ids('aside_pump').map((id) => require('./asides.js').pump(this, id, { fromTimer: true })),
        ...this.threadWork.ids('aside_cancel').map((id) => require('./asides.js').sweepCancels(this, id)),
      ]));
    }, 2000);
    // Confirmed Archive cleanup: the indexed bucket holds only unfinished operations; each advance honours its own backoff.
    this.scheduleTimer = setInterval(() => { if (this.closed) return; launch('schedulePromise', () => require('./project-schedule.js').tick(this)); }, 15000);
    this.archiveTimer = setInterval(() => { if (this.closed) return; launch('archivePromise', () => require('./archive-confirmed.js').tick(this)); }, this.archiveTickInterval ?? 2500);
    this.pollTimer = setInterval(() => {
      if (this.closed) return;
      const run = this.pollDead().catch(() => {}).finally(() => this.pollRuns.delete(run));
      this.pollRuns.add(run);
    }, 10_000);
    this.queueRetryTimer = setInterval(() => {
      if (this.closed) return;
      const run = this.retryQueues().catch(() => {}).finally(() => this.queueRetryRuns.delete(run));
      this.queueRetryRuns.add(run);
      launch('queueRetryPromise', () => require('./quiet.js').checkQuiet(this).then(() => require('./follow-through.js').check(this)));
    }, this.queueRetryInterval);
    // On its own promise, so a machine that does not answer holds up nothing else.
    const sweepRounds = this.sweepRounds = () => launch('roundStartPromise', () => require('./round-start.js').sweep(this));
    this.waitTimer = setInterval(() => { if (this.closed) return; sweepRounds(); launch('waitPromise', () => Promise.allSettled([this.pollWaiting(), this.expireCommands(), this.pollMerged(), require('./packages.js').reconcileAll(this), require('./project-follow.js').reconcileAll(this), sessions.retryWaiting(this), sessions.releaseLimits(this), require('./quota-pending.js').tick(this), autoUpdate.flushPending(this), require('./harness-update.js').tick(this)])); }, 60_000);
    this.privateSecretTimer = setInterval(() => { if (this.closed) return; launch('privateSecretPromise', () => require('./private-secrets.js').reconcileAll(this)); }, this.privateSecretInterval ?? 3000);
    this.updateTimer = setInterval(() => { if (this.closed) return; launch('updatePromise', () => autoUpdate.periodicTick(this)); }, this.updateCheckInterval);
    this.linearUpdatesTimer = setInterval(() => this.linearUpdates.tick(), 30_000);
    this.linearTimer = setInterval(() => { if (this.closed) return; launch('linearPromise', () => { this.linear.tick(); return Promise.all([this.linearBoard.sync.tick(), this.linearSetup.tick(), this.linearComments.tick(), this.linearHandoffs.tick()]); }); }, this.linearTickInterval);
    this.transcriptTimer = setInterval(() => { if (this.closed) return; launch('transcriptPromise', () => this.pruneTranscripts()); }, 60_000);
    this.usageTimer = setInterval(() => { if (this.closed) return; launch('usagePollPromise', () => this.pollIdle()); }, this.usagePollInterval ?? 60_000);
    this.usageStartTimer = setTimeout(() => { if (this.closed) return; launch('usagePollPromise', () => this.pollIdle()); }, 30_000);
    for (const timer of [this.asideTimer, this.archiveTimer, this.scheduleTimer, this.pollTimer, this.queueRetryTimer, this.waitTimer, this.privateSecretTimer, this.transcriptTimer, this.usageTimer, this.usageStartTimer, this.updateTimer, this.linearTimer, this.linearUpdatesTimer]) timer.unref();
    await Promise.allSettled(this.threadWork.ids('aside_cancel').map((id) => require('./asides.js').sweepCancels(this, id)));
    if (this.closed) return;
    launch('archivePromise', () => require('./archive-confirmed.js').tick(this));
    launch('linearPromise', () => { this.linear.tick(); return Promise.all([this.linearBoard.sync.tick(), this.linearSetup.tick(), this.linearComments.tick(), this.linearHandoffs.tick()]); });
    // Skipped with nothing scheduled, so an idle hub's startup does no extra work.
    if (this.threadWork.ids('project_schedule').length) launch('schedulePromise', () => require('./project-schedule.js').tick(this));
    sweepRounds();
    launch('mergePollPromise', () => this.pollMerged());
    launch('privateSecretPromise', () => require('./private-secrets.js').reconcileAll(this));
    await this.pollWaiting();
    await this.expireCommands();
    require('./quota-pending.js').tick(this).catch(() => {});
    await sessions.reconcileStartup(this);
    await sessions.replayRecoveryStarts(this);
    await sessions.retryWaiting(this);
  }

  trackDelivery(operation) {
    if (this.closed) return;
    this.deliveryJobs ||= new Set();
    const job = Promise.resolve().then(() => {
      if (!this.closed) return operation();
    }).catch(() => { /* saved work remains eligible for queue retry */ })
      .finally(() => this.deliveryJobs.delete(job));
    this.deliveryJobs.add(job);
  }

  async close() {
    this.closed = true;
    for (const field of ['asideTimer', 'archiveTimer', 'scheduleTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'privateSecretTimer', 'transcriptTimer', 'usageTimer', 'usageStartTimer', 'handoffSweepTimer', 'updateTimer', 'linearTimer', 'linearUpdatesTimer']) {
      clearTimeout(this[field]);
      this[field] = null;
    }
    await this.linearUpdates.close();
    await this.linearComments.close();
    await this.linear.close();
    await this.linearSetup.close();
    await Promise.all([...this.linearBoard.sync.running.values()].map(work => work.promise));
    if (this.linearPromise) await this.linearPromise;
    for (const timer of this.reconcileTimers) clearTimeout(timer);
    this.reconcileTimers.clear();
    this.reconcileScheduled.clear();
    await Promise.allSettled([...(this.deliveryJobs || []), this.updatePromise, this.nameQueue, this.projectLeadChange, ...this.pollRuns, this.usagePollPromise, this.mergePollPromise, this.asidePromise, this.archivePromise, this.schedulePromise, ...(this.archiveAdvances || []), this.transcriptPromise, this.waitPromise, this.privateSecretPromise, this.queueRetryPromise, ...this.queueRetryRuns, this.handoffSweepPromise, ...this.reconcilePromises, ...this.remotePlanPromises, ...this.state.writes.values(), ...this.threadLocks.values()].filter(Boolean));
    await require('./auto-merge.js').settled(this);
    await require('./project-follow.js').whenIdle(this);
    if (this.mergePolling) await Promise.allSettled([this.mergePolling]);
    this.chatCache.clear();
    this.assistantNotices.invalidate();
    require('./documents.js').clearCache();
  }

  machines() { return this.state.machines(); }
  projects() { return this.state.projects(); }
  machineSeen(name) { return this.lastSeen.get(name) || null; }
  async markMachineSeen(name, at = new Date().toISOString()) {
    this.lastSeen.set(name, at);
    require('./project-lead.js').machineSeen(this, name);
    if (this.seenSaved.has(name) && this.now() - this.seenSaved.get(name) < 60_000) return at;
    const reservation = this.now();
    this.seenSaved.set(name, reservation);
    try { await this.state.markMachineSeen(name, at); }
    catch (error) {
      if (this.seenSaved.get(name) === reservation) this.seenSaved.delete(name);
      throw error;
    }
    return at;
  }
  machine(name) { return this.state.machine(name); }
  threadPath(id) { return this.state.threadPath(id); }
  async thread(id) { const thread = await this.state.thread(id); if (!thread.provider && thread.cli && thread.sessions?.length) { thread.provider = require('./providers.js').providerOf(thread.cli); await this.state.save(thread); } return thread; }
  save(thread, options) {
    require('./succession.js').syncRecoveryNotice(thread);
    return this.state.save(thread, options);
  }
  updateThread(id, operation, options) { return this.state.updateThread(id, operation, options); }
  // State's queue makes a single write atomic. This separate lock covers the read, remote
  // call, mutation and save that make up one thread operation; nested save() calls remain safe.
  withThread(id, operation) {
    const previous = this.threadLocks.get(id) || Promise.resolve();
    const work = previous.catch(() => {}).then(operation);
    // The chain swallows a refused operation's error; the caller still gets it from `work`.
    const retained = work.catch(() => {}).finally(() => {
      if (this.threadLocks.get(id) === retained) this.threadLocks.delete(id);
    });
    this.threadLocks.set(id, retained);
    return work;
  }
  isThreadLocked(id) { return this.threadLocks.has(id); }
  scheduleBackground(key, id, operation) {
    if (this.backgroundOps.has(key)) return;
    this.backgroundOps.add(key);
    this.withThread(id, operation).catch(() => {}).finally(() => { this.backgroundOps.delete(key); });
  }
  withProject(key, operation) {
    const previous = this.projectLocks.get(key) || Promise.resolve();
    const work = previous.catch(() => {}).then(operation);
    const retained = work.catch(() => {}).finally(() => { if (this.projectLocks.get(key) === retained) this.projectLocks.delete(key); });
    this.projectLocks.set(key, retained);
    return work;
  }
  withProjectDispatch(key, operation) {
    const previous = this.projectDispatchLocks.get(key) || Promise.resolve();
    const work = previous.catch(() => {}).then(operation);
    const retained = work.catch(() => {}).finally(() => { if (this.projectDispatchLocks.get(key) === retained) this.projectDispatchLocks.delete(key); });
    this.projectDispatchLocks.set(key, retained);
    return work;
  }
  async withChatThread(id, operation) {
    this.transcriptPending.set(id, (this.transcriptPending.get(id) || 0) + 1);
    try { return await this.withThread(id, operation); }
    finally {
      const remaining = this.transcriptPending.get(id) - 1;
      if (remaining) this.transcriptPending.set(id, remaining); else this.transcriptPending.delete(id);
    }
  }
  async withTranscriptRead(id, operation) {
    this.transcriptPending.set(id, (this.transcriptPending.get(id) || 0) + 1);
    try { return await operation(); }
    finally {
      const remaining = this.transcriptPending.get(id) - 1;
      if (remaining) this.transcriptPending.set(id, remaining); else this.transcriptPending.delete(id);
    }
  }
  pruneTranscripts() {
    for (const [key, entry] of this.transcripts) if (this.now() - entry.lastRead > 600_000 && !this.transcriptPending.get(entry.thread)) this.transcripts.delete(key);
  }
  saveWithLeadName(thread) {
    const work = this.nameQueue.catch(() => {}).then(async () => {
      if (!thread.lead_name) {
        const { chooseName, namesFor } = require('./names.js');
        thread.lead_name = chooseName(await this.pollingThreads(), namesFor(await require('./settings.js').load(this)));
      }
      await this.save(thread);
    });
    this.nameQueue = work.catch(() => {});
    return work;
  }
  allThreads() { return this.state.allThreads(); }
  pollingThreads() { return this.state.pollingThreads(); }
  pollingThread(id) { return this.state.pollingThread(id); }
  threadSnapshot(id) { return this.state.threadSnapshot(id); }
  async migrateListSnapshot(snapshot) {
    const id = snapshot.id;
    if (snapshot.provider || !snapshot.cli || !snapshot.sessions?.length) return snapshot;
    const provider = require('./providers.js').providerOf(snapshot.cli);
    const { POLLING_FACTS, projectThread } = require('./polling.js');
    const compact = Boolean(snapshot[POLLING_FACTS]);
    const persist = capture => this.state.withListUpdate(async () => {
      const thread = await this.thread(id);
      if (!capture) return null;
      return compact ? projectThread(thread) : thread;
    });
    if (this.isThreadLocked(id)) {
      this.scheduleBackground(`migrate:${id}`, id, () => persist(false));
      return { ...snapshot, provider };
    }
    return this.withThread(id, () => persist(true));
  }
  async readSnapshot(id, { locked = true } = {}) {
    const thread = await this.threadSnapshot(id);
    if (!thread.provider && thread.cli && thread.sessions?.length) {
      if (locked) return this.thread(id);
      if (!this.isThreadLocked(id)) return this.withThread(id, () => this.thread(id));
      this.scheduleBackground(`migrate:${id}`, id, () => this.thread(id));
      return { ...thread, provider: require('./providers.js').providerOf(thread.cli) };
    }
    return thread;
  }
  // The existing node reachability state: a call with no HTTP answer marks the machine down until its
  // next answer, of any status. Archive warnings read it through `machineReachability`.
  noteMachine(machine, error) {
    const down = this.machineDown ||= new Map();
    if (error && !error.status) down.set(machine, new Date().toISOString());
    else down.delete(machine);
  }
  machineReachability(machine) {
    if (this.machineDown?.has(machine)) return 'offline';
    return this.machineSeen(machine) ? 'online' : 'unknown';
  }
  async call(machine, ...args) {
    let result;
    try { result = await this.client.call(machine, ...args); }
    catch (error) { this.noteMachine(machine, error); throw error; }
    this.noteMachine(machine);
    await this.markMachineSeen(machine);
    return result;
  }
  async prepareCall(machine, ...args) {
    const send = await this.client.prepareCall(machine, ...args);
    return async () => {
      let result;
      try { result = await send(); }
      catch (error) { this.noteMachine(machine, error); throw error; }
      this.noteMachine(machine);
      await this.markMachineSeen(machine);
      return result;
    };
  }
  authenticatesMachine(request) { return this.client.authenticates(request); }
  session(thread, name) { return sessions.session(thread, name); }
  startSession(thread, input) { return sessions.startSession(this, thread, input); }
  enqueue(thread, name, text, source, first, options) {
    return sessions.enqueue(this, thread, name, text, source, first, options);
  }
  takeBack(id, body) { return this.withThread(id, async () => { const thread = await this.thread(id); handoff.refuseFrozen(this, thread); return sessions.takeBack(this, thread, body || {}); }); }
  sendNow(id, at, options) { return sessions.requestSendNow(this, id, String(at || ''), options); }
  deliver(thread, name, options) { return sessions.deliver(this, thread, sessions.session(thread, name), options); }
  appendSent(thread, entries) { return this.state.appendSent(thread.id, entries); }
  readSent(thread) { return this.state.readSent(thread.id); }
  async gallery(payload) { return this.withThread(payload.thread_id, () => this.updateThread(payload.thread_id, thread => require('./gallery.js').accept(this, thread, payload))); }
  async event(payload, machineAuthority) {
    const receivedAt = new Date().toISOString();
    const authenticateMachine = typeof machineAuthority === 'function' ? machineAuthority : () => machineAuthority;
    const result = await this.withThread(payload.thread_id, () => sessions.event(this, payload, receivedAt, {
      deferDelivery: true, authenticateMachine,
    }));
    // Waiting launches can require other thread locks and machine I/O. They are a wake,
    // not part of the durable event receipt; the periodic pass also retries them.
    if (payload.type === 'ready') require('./round-start.js').wake(this, payload.thread_id);
    const attributionPending = this.quotaPendingIndex?.has(payload.thread_id);
    if (attributionPending && !result.duplicate) require('./quota-pending.js').wake(this, payload.thread_id);
    if ((payload.reading || attributionPending) && !result.duplicate) setImmediate(() => {
      if (!this.closed) sessions.retryWaiting(this).catch(() => {});
    });
    return result;
  }
  async sessionRequest(payload, authenticatedMachine, transport = {}) {
    const thread = await threads.threadBySession(this, payload.calling_session);
    const caller = thread.sessions.find(session => session.name === payload.calling_session);
    if (['recovery-read', 'recovery-settle'].includes(payload.action)) {
      if (!authenticatedMachine || await authenticatedMachine() !== await require('./settings.js').canonicalMachine(this, thread.machine)) {
        throw appError(403, 'helper recovery machine authority required');
      }
      return this.withThread(thread.id, async () => {
        const fresh = await this.thread(thread.id);
        const author = fresh.sessions.find(item => item.name === caller?.name);
        if (!author?.live || author.session_instance !== caller.session_instance || fresh.machine !== thread.machine) {
          throw appError(403, 'recovery caller changed or ended');
        }
        return require('./helper-recovery.js').request(this, fresh, author, payload);
      });
    }
    const comparisonStart = payload.action === 'start' && (caller?.comparison_build?.mode === 'comparison'
      || (payload.role === 'sub-lead' && thread.cards?.some(card => card._comparison_build?.mode === 'comparison')));
    const verification = typeof payload.action === 'string' && payload.action.startsWith('verification-');
    const comparisonList = payload.action === 'list' && caller?.role === 'sub-lead' && caller.comparison_build?.mode === 'comparison';
    if (authenticatedMachine && (comparisonStart || verification || comparisonList) && await authenticatedMachine() !== thread.machine) throw appError(403, 'comparison machine authority required');
    if (payload.action === 'verification-open') return sessions.verificationOpen(this, thread.id, payload);
    if (payload.action === 'verification-omit') return sessions.verificationOmit(this, thread.id, payload);
    if (payload.action === 'verification-settle') return sessions.verificationSettle(this, thread.id, payload);
    if (payload.action === 'verification-reconcile') return require('./comparison-recovery.js').reconcileRequest(this, thread.id, payload);
    if (payload.action === 'verification-report') return this.withCoordinatedThread(thread.id, async () => require('./comparison-recovery.js').readRequest(await this.thread(thread.id), payload));
    if (payload.action === 'start' && typeof payload.attempt_id === 'string' && payload.attempt_id) {
      const source = authenticatedMachine && await authenticatedMachine();
      const checkMachine = async current => {
        if (authenticatedMachine && source !== await require('./settings.js').canonicalMachine(this, current.machine)) {
          throw appError(403, 'launch machine authority required');
        }
      };
      await checkMachine(thread);
      // A fast native tool can arrive while the hub is saving its parent's
      // launch. Only the authenticated machine can supply the missing stamp.
      const stamp = transport.nativeInstance;
      if (stamp !== undefined && (!authenticatedMachine || typeof stamp !== 'string' || !stamp
          || (caller.session_instance && caller.session_instance !== stamp))) {
        throw appError(403, 'launch caller changed or ended');
      }
      const verifyCaller = author => {
        if (!author?.live || author.session_instance !== (stamp ?? caller.session_instance)
            || (stamp !== undefined && author.transport !== 'native')) {
          throw appError(403, 'launch caller changed or ended');
        }
      };
      if (sessions.recoveryForStart(thread, caller, payload)) {
        return require('./launch-admission.js').admitRecovery(this, thread.id, caller, payload, transport, {
          prepare: async () => {
            const current = await this.thread(thread.id);
            await checkMachine(current);
            const author = current.sessions.find(s => s.name === caller.name);
            verifyCaller(author);
            return sessions.prepareRecovery(this, payload);
          },
          dispatch: prepared => sessions.dispatchRecovery(this, prepared),
          settle: (prepared, receipt) => sessions.settleRecovery(this, prepared, receipt),
        });
      }
      return require('./launch-admission.js').admit(this, thread.id, caller, payload, transport, async () => {
        const current = await this.thread(thread.id);
        await checkMachine(current);
        const author = current.sessions.find(session => session.name === caller.name);
        verifyCaller(author);
        return sessions.sessionRequest(this, payload);
      });
    }
    if (['switch-base', 'create-branch'].includes(payload.action)) return sessions.sessionRequest(this, payload);
    return this.withThread(thread.id, () => sessions.sessionRequest(this, payload));
  }
  pollDead() { return sessions.pollDead(this); }
  pollIdle() {
    if (!this.usagePolling) this.usagePolling = require('./usage-poll.js').pollIdle(this).finally(() => { this.usagePolling = null; });
    return this.usagePolling;
  }
  retryQueues() { return sessions.retryQueues(this); }
  async acceptCard(payload, comparisonAuthority) {
    if (payload?.kind === 'private_secret') {
      const thread = await this.state.thread(payload.thread_id);
      const session = this.session(thread, payload.session);
      if (require('./succession.js').gateClosed(session)) throw appError(409, 'Lead initialization is still gated: finish the context-only turn first.');
      return require('./private-secrets.js').acceptCard(this, payload);
    }
    let head, deadline, observations;
    if (payload.kind === 'done') {
      // Only a thread with a name still to settle waits for its lock before the pull request check.
      if (require('./branch-name.js').waiting(await this.state.thread(payload.thread_id))) {
        await this.withThread(payload.thread_id, async () => {
          await require('./branch-name.js').requireSettled(this, await this.thread(payload.thread_id));
        });
      }
      const thread = await this.state.thread(payload.thread_id);
      const session = this.session(thread, payload.session);
      if (require('./succession.js').gateClosed(session)) throw appError(409, 'Lead initialization is still gated: finish the context-only turn first.');
      if (require('./rounds.js').currentCards(thread).some(c => c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at)) throw appError(422, 'post-verification is still running; finish or skip it before posting done');
      if (!special(thread)) {
        const { session: ignoredSession, thread_id: ignoredThread, delivery_id: ignoredDelivery, ...input } = payload;
        const checked = validate('done', input, session.role, { machine: true });
        if (checked.ok) {
          const multi = require('./multi-repo.js');
          if (multi.isMultiRepoThread(thread)) {
            if (!checked.card.prs) throw appError(422, 'prs required for multi-repo threads');
            for (const entry of checked.card.prs) {
              const member = multi.memberRepo(thread, entry.repo);
              if (!member) throw appError(422, `unknown repository: ${entry.repo}`);
              const slug = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/\d+$/.exec(entry.pr_url)?.[1];
              if (!member.origin_slug || slug?.toLowerCase() !== member.origin_slug.toLowerCase()) throw appError(422, `pull request does not match ${entry.repo}`);
            }
            head = multi.compositeDoneHead(checked.card.prs);
            deadline = Date.now() + 20000;
            let timer;
            const checks = Promise.all([
              ...checked.card.prs.map(entry => { const member = multi.memberRepo(thread, entry.repo); return require('./pr-gate.js').checkPr({ ...thread, default_branch: member.default_branch }, entry); }),
              this.call(thread.machine, '/v1/threads/changed-repos', 'POST', { worktree: thread.worktree, repos: thread.multi_repo.repos }, 20000).catch(() => { throw appError(503, `${thread.machine} is not reachable`); }),
            ]);
            let results;
            try { results = await Promise.race([checks, new Promise((_, reject) => { timer = setTimeout(() => reject(appError(422, 'timed out checking pull requests on GitHub; try again')), 20000); })]); } finally { clearTimeout(timer); }
            const changed = results.pop();
            observations = results;
            const failure = results.find(result => !result.ok);
            const missing = changed.changed.some(alias => !checked.card.prs.some(p => p.repo === alias));
            if (failure || missing) {
              const seenPaths = checked.card.prs.filter((_, i) => results[i].has_checks).map(entry => multi.memberRepo(thread, entry.repo).path);
              if (seenPaths.length) await require('./settings.js').recordProjectCiSeen(this, seenPaths).catch(() => {});
              throw appError(422, failure ? failure.reason : 'a changed repository is missing from prs');
            }
          } else {
            if (checked.card.prs) throw appError(422, 'prs is only supported on multi-repo threads');
            const result = await require('./pr-gate.js').checkPr(thread, checked.card);
            observations = [result];
            if (!result.ok) {
              if (result.has_checks) await require('./settings.js').recordProjectCiSeen(this, [thread.project]).catch(() => {});
              throw appError(422, result.reason);
            }
          }
        }
      }
    }
    const result = await this.withThread(payload.thread_id, async () => {
      if (deadline) {
        if (Date.now() >= deadline) throw appError(422, 'timed out checking pull requests on GitHub; try again');
      }
      return cards.acceptCard(this, payload, head, deadline, observations, comparisonAuthority);
    });
    if (result?._privateSecretCancel) {
      const admissionId = result._privateSecretCancel;
      delete result._privateSecretCancel;
      await require('./private-secrets.js').reconcileAdmission(this, payload.thread_id, admissionId, { allowCreate: false }).catch(() => {});
    }
    if (result.kind === 'done' && !result[cards.REPLAY]) await require('./packages.js').memberEvent(this, payload.thread_id, 'done');
    if (!result.targetThread) return head && result.kind === 'done' && !result[cards.REPLAY] ? { id: result.id, kind: 'done', head: result.head } : result;
    const delivery = await require('./peer-log.js').forward(this, payload.thread_id, result.targetThread, result.card.id);
    return delivery?.held ? { ...result.card, held: true } : result.card;
  }
  createThread(input) { return threads.createThread(this, input); }
  threadBySession(name) { return threads.threadBySession(this, name); }
  createStub(parent, card) { return threads.createStub(this, parent, card); }
  updateStub(id, input) { return this.withThread(id, () => threads.updateStub(this, id, input)); }
  openStub(id, input) { return this.withThread(id, () => threads.openStub(this, id, input)); }
  async withCoordinatedThread(id, operation) {
    const snapshot = await this.state.thread(id).catch(() => null);
    if (snapshot?.package_of) {
      const coordinator = await this.state.thread(snapshot.package_of).catch(() => null);
      if (coordinator && !coordinator.handed_off) {
        return this.withThread(coordinator.id, () => this.withThread(id, operation));
      }
    }
    return this.withThread(id, operation);
  }
  async restartLead(id, by, options = {}) {
    await require('./live-restart.js').reconcileThread(this, id);
    return require('./succession.js').withRestartAdmission(this, id, async ({ preparationCancelled } = {}) => {
      const projectLead = require('./project-lead.js');
      const leadInput = require('./lead-input.js');
      const before = await this.thread(id);
      if (before.lead_succession?.length) await sessions.reconcileLeadThread(this, before);
      const preserved = [];
      for (const s of before.sessions || []) {
        if (s.role !== 'lead' || s.live) continue;
        const raw = (s.queue?.length ? s.queue : before.queues?.[s.name]) || [];
        const unresolved = raw.filter((entry) => leadInput.shouldPreserveOnEndedLead(entry, s));
        if (unresolved.length) preserved.push({ sessionName: s.name, unresolved });
      }
      this._restartPreserved ||= new Map();
      if (preserved.length) this._restartPreserved.set(id, preserved);
      try {
        const lead = await threads.restartLead(this, id, by, { ...(options && typeof options === 'object' ? options : {}), preparationCancelled });
        if (preserved.length) {
          const fresh = await this.thread(id);
          const newLead = (fresh.sessions || []).find((s) => s.name === lead?.name);
          if (newLead && sessions.restoreUnresolvedEntriesToOriginals(this, fresh, newLead)) {
            await this.save(fresh);
          }
        }
        await projectLead.recordStart(this, id, null);
        return lead;
      } catch (error) {
        if (error?.restartNotNeeded) throw error;
        // A refusal because a lead is live (running or waiting for a slot) is not a failed start.
        const current = await this.thread(id);
        if (await require('./quiet.js').leadStartFailed(this, current, error)) await this.save(current);
        if (!current.sessions.some((item) => item.role === 'lead' && item.live)) await projectLead.recordStart(this, id, error);
        throw error;
      } finally {
        this._restartPreserved.delete(id);
      }
    }, undefined, undefined, options?.guard);
  }
  liveRestartLead(id, body, options) {
    return require('./live-restart.js').startOrReplay(this, id, body || {}, options);
  }
  async archive(id, by) {
    const confirmed = require('./archive-confirmed.js');
    await require('./round-start.js').settleForArchive(this, id);
    await require('./base-switch.js').settleForArchive(this, id);
    const running = this.withCoordinatedThread(id, () => threads.archive(this, id, by));
    confirmed.trackLegacy(this, id, running);
    const result = await running;
    const after = await this.thread(id);
    // A confirmed Archive emits its member outcome itself, once ownership has resolved.
    if (after.archived && !confirmed.closed(after)) await require('./packages.js').memberEvent(this, id, 'archived');
    return result;
  }
  archivedDocument(id, file) { return threads.archivedDocument(this, id, file); }
  dismiss(id, cardId) { return this.withThread(id, () => threads.dismiss(this, id, cardId)); }
  async press(id, cardId, input, by) {
    const result = await this.withThread(id, () => threads.press(this, id, cardId, input, by));
    const privateSecretCancel = result._privateSecretCancel;
    if (privateSecretCancel) {
      delete result._privateSecretCancel;
      const after = await require('./private-secrets.js').reconcileAdmission(this, id, privateSecretCancel, { allowCreate: false }).catch(() => null);
      if (after?.state) result.state = after.state;
    }
    require('./round-start.js').wake(this, id);
    const skip = result._postVerifySkip;
    if (skip) {
      delete result._postVerifySkip;
      setImmediate(async () => {
        if (skip.deliverTo) await this.withThread(id, async () => { const thread = await this.thread(id); const target = thread.sessions.find(s => s.name === skip.deliverTo); if (target) await sessions.deliver(this, thread, target); }).catch(() => {});
        await sessions.cancelPostVerifySessions(this, id, skip.cardId).catch(() => {});
      });
    }
    const problem = result._postStartProblem;
    if (problem) {
      delete result._postStartProblem;
      if (problem.action === 'try-again') {
        if (!this._startProblemRetry) {
          this._startProblemRetry = true;
          setImmediate(async () => {
            try { require('./usage.js').clearCache(this); await sessions.retryWaiting(this); }
            catch (error) { console.error('Start-problem retry failed:', error.name); }
            finally { this._startProblemRetry = false; }
          });
        }
      } else {
        setImmediate(() => require('./harness-update.js').request(this, problem.machine, problem.provider).catch(error => console.error('Requested update failed:', error.name)));
      }
    }
    const restart = result._postLeadRestart;
    if (restart) {
      delete result._postLeadRestart;
      setImmediate(() => this.runLeadRestartPress(id, restart));
    }
    return result;
  }
  async runLeadRestartPress(id, { cardId, attemptId, stallId, by }) {
    const succession = require('./succession.js');
    const quiet = require('./quiet.js');
    const stalledLead = thread => quiet.pressedLead(thread, { cardId, attemptId, stallId });
    const guard = thread => Boolean(stalledLead(thread));
    let failure, notNeeded = false;
    try {
      if (this.closed) return;
      const lead = await this.withThread(id, async () => stalledLead(await this.thread(id)));
      if (!lead) { notNeeded = true; return; }
      if (lead.live && succession.gateClosed(lead)) {
        await succession.withRestartAdmission(this, id, async () => {
          const thread = await this.thread(id);
          const current = stalledLead(thread);
          if (current?.live && succession.gateClosed(current)) {
            await succession.requestGatedRestart(this, thread, current, { recovery: true, by, attemptId, guard });
          }
        }, () => false);
      } else if (lead.live) {
        await this.liveRestartLead(id, { expected_lead: lead.name, attempt_id: attemptId }, { guard });
      } else {
        await this.restartLead(id, by, { guard });
      }
    } catch (error) {
      if (error?.restartNotNeeded) notNeeded = true;
      else failure = { id: attemptId, message: error?.message || String(error) };
    } finally {
      try {
        await this.withThread(id, async () => {
          this._leadRestartCalls.delete(id);
          const thread = await this.thread(id);
          const card = thread.cards.find(item => item.id === cardId);
          const dropAttempt = notNeeded && card?.attempt?.id === attemptId;
          if (dropAttempt) delete card.attempt;
          if (quiet.syncRestartCards(this, thread, failure) || dropAttempt) await this.save(thread);
        });
      } catch (error) {
        console.error('Saving the Restart lead outcome:', error.message);
      }
    }
  }
  async expireCommands(now = Date.now()) {
    const settings = require('./settings.js');
    const expiry = (await settings.load(this)).command_expiry_minutes;
    if (expiry === 0) return;
    for (const t of await require('./thread-work.js').snapshotsFor(this, 'waiting_command')) {
      if (t.archived || handoff.frozen(this, t) || !(t.cards || []).some(card => cards.isCommandExpired(card, expiry, now))) continue;
      await this.withThread(t.id, async () => {
        const thread = await this.thread(t.id);
        if (thread.archived || handoff.frozen(this, thread)) return;
        for (const card of thread.cards || []) {
          if (!cards.isCommandExpired(card, expiry, now)) continue;
          const freshExpiry = (await settings.load(this)).command_expiry_minutes;
          if (freshExpiry === 0) break;
          if (cards.isCommandExpired(card, freshExpiry, now)) await cards.applyCommandState(this, thread, card.id, { state: 'expired' });
        }
      });
    }
  }
  pollWaiting() { return threads.pollWaiting(this); }
  pollMerged() {
    if (this.mergePolling) return Promise.resolve();
    return this._runMergePoll();
  }
  triggerMergePoll() {
    if (this.mergePolling) { this.mergePollRerun = true; return this.mergePolling; }
    return this._runMergePoll();
  }
  _runMergePoll() {
    this.mergePolling = (async () => {
      do { this.mergePollRerun = false; await threads.pollMerged(this); } while (this.mergePollRerun);
      this.sweepRounds?.();
    })().finally(() => { this.mergePolling = null; });
    return this.mergePolling;
  }
  runHandoffOperation(id, options) { return require('./handoff-ops.js').runOperation(this, id, options); }
  createLocked(input) { return require('./handoff-ops.js').createLocked(this, input); }
  advanceLocked(thread, file) { return require('./handoff-ops.js').advanceLocked(this, thread, file); }
  runLocked(thread, reimport) { return require('./handoff-ops.js').runLocked(this, thread, reimport); }
  startHandoffCreate(input) { return require('./handoff-ops.js').startCreate(this, input); }
  startHandoffAdvance(thread, file) { return require('./handoff-ops.js').startAdvance(this, thread, file); }
  undoHandoff(id) { return require('./handoff-ops.js').undo(this, id); }
  cancelHandoff(id) { return require('./handoff-ops.js').cancel(this, id); }
  importHandoff(bytes, machine, project) { return require('./handoff-import.js').importHandoff(this, bytes, machine, project); }
  async exportThread(id) {
    const confirmed = require('./archive-confirmed.js');
    let result;
    try {
      result = await handoff.exportThread(this, id);
      const succession = require('./succession.js');
      const thread = await this.threadSnapshot(id);
      if (!confirmed.closed(thread) && succession.needsGatedReconcile(this, thread)) {
        const retirement = succession.reconcileGated(this, id);
        // A package member's export must return even while its coordinator is locked.
        if (!thread.package_of) await retirement;
      }
    } catch (error) {
      const outcome = confirmed.legacyReply(await this.threadSnapshot(id).catch(() => null));
      if (outcome) return outcome;
      throw error;
    }
    return confirmed.legacyReply(await this.threadSnapshot(id)) || result;
  }
  async handoffBanner(id) {
    for (;;) {
      const snapshot = await this.withThread(id, async () => {
        const thread = await this.thread(id);
        if (!thread.handed_off) throw require('./state.js').appError(404, 'thread has not been handed off');
        if (thread.handoff_op?.kind === 'undo') return { cached: { state: 'undo-unfinished', at: thread.handed_off.at, last_error: thread.handoff_op.last_error, can_cancel: !thread.handoff_op.claim_landed } };
        const cached = this.handoffInspect.get(id);
        if (cached && cached.head === thread.handed_off.head && cached.at === thread.handed_off.at && Date.now() - cached.time < 60_000) return { cached: cached.value };
        return { thread };
      });
      if (snapshot.cached) return snapshot.cached;
      const value = await handoff.banner(this, snapshot.thread);
      const current = await this.withThread(id, async () => {
        const thread = await this.thread(id);
        if (!thread.handed_off) throw require('./state.js').appError(404, 'thread has not been handed off');
        if (thread.handed_off.head !== snapshot.thread.handed_off.head || thread.handed_off.at !== snapshot.thread.handed_off.at) return false;
        this.handoffInspect.set(id, { head: thread.handed_off.head, at: thread.handed_off.at, time: Date.now(), value });
        return true;
      });
      if (current) return value;
    }
  }
  handoffFile(id) { return this.withThread(id, async () => { const thread = await this.thread(id); return { bytes: await handoff.savedFile(this, thread), filename: handoff.handoffFileName(thread.title) }; }); }
  frozen(thread) { return handoff.frozen(this, thread); }
  quietReason(thread) { return handoff.quietReason(this, thread); }
  exportReason(thread, status, options) { return handoff.exportReason(this, thread, status, options); }
  async refreshHandoffStatus(snapshot) {
    try {
      const status = await this.client.handoff(snapshot.machine, {
        action: 'status', thread_id: snapshot.id, project: snapshot.project,
        worktree: snapshot.worktree, ...require('./branch-name.js').branchField(snapshot), ...(snapshot.slug ? { slug: snapshot.slug } : {}),
      });
      if (status.result === 'failed') return;
      await this.withThread(snapshot.id, async () => {
        const current = await this.thread(snapshot.id);
        if (!current.archived && !current.handed_off && ['machine', 'project', 'worktree', 'slug', 'branch'].every((key) => current[key] === snapshot[key])) this.handoffStatus.set(snapshot.id, status);
      });
    } catch { /* Keep the last successful status until the next refresh. */ }
  }
  async _runChatWithHandoff(id, assemble) {
    let snapshot = this.runningHandoffOps.has(id) ? await this.withChatThread(id, assemble) : await this.withTranscriptRead(id, assemble);
    if (this.runningHandoffOps.has(id)) {
      snapshot = await this.withChatThread(id, assemble);
    } else if (snapshot.thread.handoff_op) {
      const latest = await this.threadSnapshot(id);
      if (this.runningHandoffOps.has(id)) snapshot = await this.withChatThread(id, assemble);
      else if (!latest.handoff_op || latest.handoff_op.last_error !== snapshot.thread.handoff_op.last_error || latest.handoff_op.claim_landed !== snapshot.thread.handoff_op.claim_landed) snapshot = await this.withTranscriptRead(id, assemble);
    }
    const thread = snapshot.thread;
    const last = this.handoffStatusAt.get(id);
    const refresh = !thread.archived && !thread.handed_off && thread.worktree && (thread.slug || thread.package) && (last === undefined || Date.now() - last >= 60_000);
    if (refresh) this.handoffStatusAt.set(id, Date.now());
    require('./remote-plan.js').refresh(this, thread);
    if (refresh) this.refreshHandoffStatus(thread).catch(() => {});
    return snapshot;
  }
  async chat(id) {
    const assemble = async () => {
      const { result, thread } = await chat.chatWithSnapshot(this, id);
      const reason = this.exportReason(thread, this.handoffStatus.get(id));
      result.thread.export = { ok: !reason, reason };
      result.thread.handoff_op = thread.handoff_op ? { kind: thread.handoff_op.kind, last_error: thread.handoff_op.last_error, can_cancel: !thread.handoff_op.claim_landed } : null;
      const liveRestart = require('./live-restart.js');
      const currentLead = currentLiveLead(thread) || liveRestart.heldQueueTarget(thread);
      result.thread.restart_pending = liveRestart.isPending(thread);
      result.thread.restart_can_queue = await liveRestart.canAcceptHeldInput(this, thread);
      result.thread.first_start_waiting = Boolean(require('./threads.js').firstStartQueueTarget(thread));
      result.thread.restart_start_wait = require('./succession.js').gatedStartWait(thread);
      result.thread.restart_send_now_blocked = liveRestart.isSendNowBlocked(thread, currentLead)
        || Boolean(currentLead && require('./succession.js').blocksDelivery(thread, currentLead));
      result.thread.restart = liveRestart.latestOutcome(thread);
      delete result.thread._live_restart;
      delete result.thread._live_restart_history;
      delete result.thread._ended_restart_identities;
      return { result, thread };
    };
    return (await this._runChatWithHandoff(id, assemble)).result;
  }
  async conditionalChat(id, { ifNoneMatch, compact, encoding } = {}) {
    const { conditionalChat, decorateChatResult } = require('./chat-cache.js');
    const snapshot = await this._runChatWithHandoff(id, () => conditionalChat(this, id, {
      ifNoneMatch,
      compact,
      encoding,
      cache: this.chatCache,
      noticeIndex: this.assistantNotices,
      decorate: decorateChatResult,
      includeThread: true,
    }));
    const { thread, ...response } = snapshot;
    return response;
  }
  features() { return views.features(this); }
  sessions() { return views.sessions(this); }
  findSessionMachine(name) { return views.findSessionMachine(this, name); }
}

module.exports = { DEFAULT_STATE, Hub, handle, transcriptItems: chat.transcriptItems };
