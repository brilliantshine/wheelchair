#!/usr/bin/env node
'use strict';
/*
 * Wheelchair machine service.  The HTTP API is documented in machine/API.md.
 *
 * Spec citations: configuration, credentials, tmux ownership and readiness are
 * "Machine service on the hub"; transcript copies and worktrees are
 * "Branches and checkouts"; card delivery is "How the app reads and drives a
 * session".  Keep those contracts here instead of teaching callers tmux/git.
 */
const { die, accountDir } = require('./lib/service/values');
const { INSTALL_WAIT_LIMIT_MS, ROOT, DEFAULT_STATE, PREVIEW_TIMEOUT_MS, HUB_HEADER } = require('./lib/service/constants');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { createTmpCleanup, parsePositiveMs } = require('./lib/tmp-cleanup');
const { TryService } = require('./lib/try');
const { createProjectTools } = require('./lib/project-tools');
const { commandAsync, command } = require('./lib/service/run-command');
const { SignInGeneration } = require('./lib/agy-sign-in');
const { AsideTurns } = require('./lib/aside-turns');
const { atomicWrite, readJson } = require('./lib/service/files');
const connectors = require('../connectors');
const { ActivityTracker } = require('./lib/activity');
const crypto = require('node:crypto');
const { requestJson } = require('./lib/service/http');
const { VerifierReportLookup } = require('./lib/verifier-report-lookup');
const { adapters } = require('./lib/service/adapters');
const { SudoRequests } = require('./lib/sudo');
const { WriterLedger, createScanner } = require('./lib/writer-ledger');
const { ArchiveConfirmed } = require('./lib/archive-confirmed');
const { CommandRequests } = require('./lib/commands');
const { ScreenManager } = require('./lib/screen');
const { WinBridge } = require('./lib/win');
const { createAsyncTraceLogger } = require('./lib/hook-timing');
const { createTerminalTyping } = require('./lib/terminal-typing');
const leadInput = require('./lib/lead-input');
const { scrubOutput } = require('../connectors/common');
const { createLeadTerminalController } = require('./lib/lead-terminal');
const http = require('node:http');
const { closeDiscovery } = require('./lib/internal-agent-files');
const { normalizeGithubOrigin } = require('./lib/service/repositories');
const { installMethods } = require('./lib/service/install');
const { StateMethods } = require('./lib/service/state');
const { TmuxMethods } = require('./lib/service/tmux');
const { StartupMethods } = require('./lib/service/startup');
const { CleanupMethods } = require('./lib/service/cleanup');
const { UploadsMethods } = require('./lib/service/uploads');
const { SuccessionMethods } = require('./lib/service/succession');
const { WorktreesMethods } = require('./lib/service/worktrees');
const { ToolPrepRunsMethods } = require('./lib/service/tool-prep-runs');
const { ComparisonLaunchMethods } = require('./lib/service/comparison-launch');
const { StartMethods } = require('./lib/service/start');
const { LaunchMethods } = require('./lib/service/launch');
const { SwitchMethods } = require('./lib/service/switch');
const { AccountsMethods } = require('./lib/service/accounts');
const { StatusMethods } = require('./lib/service/status');
const { ReadinessMethods } = require('./lib/service/readiness');
const { TurnActivityMethods } = require('./lib/service/turn-activity');
const { CompactionMethods } = require('./lib/service/compaction');
const { MessageStartRecordsMethods } = require('./lib/service/message-start-records');
const { SubmitMethods } = require('./lib/service/submit');
const { SubmitRecordsMethods } = require('./lib/service/submit-records');
const { FollowUpdatesMethods } = require('./lib/service/follow-updates');
const { StopMethods } = require('./lib/service/stop');
const { ArchiveMethods } = require('./lib/service/archive');
const { TranscriptsMethods } = require('./lib/service/transcripts');
const { SpoolMethods } = require('./lib/service/spool');
const { VerifierStopsMethods } = require('./lib/service/verifier-stops');
const { HooksMethods } = require('./lib/service/hooks');
const { GitMethods } = require('./lib/service/git');
const { HandoffMethods } = require('./lib/service/handoff');
const { UpdateMethods } = require('./lib/service/update');
const { RoutesMachineMethods } = require('./lib/service/routes-machine');
const { RoutesThreadsMethods } = require('./lib/service/routes-threads');
const { RoutesMethods } = require('./lib/service/routes');
const { RoutesAgentMethods } = require('./lib/service/routes-agent');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) die(`unknown argument ${key}`);
    if (key.startsWith('--native') && Object.hasOwn(out, key.slice(2))) die('duplicate option ' + key);
    out[key.slice(2)] = argv[++i];
  }
  return require('./lib/native/selection').startup(out);
}
class MachineService {

  constructor(options) {
    this.branchRenameLimitMs = options.branchRenameLimitMs ?? 6000;
    this.installWaitLimitMs = options.installWaitLimitMs ?? INSTALL_WAIT_LIMIT_MS;
    this.root = options.root || ROOT;
    this.updateOpInFlight = false;
    this.stateDir = path.resolve(options.stateDir || DEFAULT_STATE);
    const realService = this.stateDir === path.resolve(DEFAULT_STATE);
    let tmpRoot, extraStrayRoots = [];
    if (options.tmpRoot !== undefined) tmpRoot = path.resolve(options.tmpRoot);
    else if (!realService) tmpRoot = path.join(this.stateDir, 'tmp');
    else if (process.env.WHEELCHAIR_TMP_ROOT) tmpRoot = path.resolve(process.env.WHEELCHAIR_TMP_ROOT);
    else {
      tmpRoot = process.platform === 'win32' ? os.tmpdir() : '/tmp';
      if (process.platform === 'darwin' && fs.realpathSync(os.tmpdir()) !== fs.realpathSync('/tmp')) extraStrayRoots = [os.tmpdir()];
    }
    this.tmpCleanup = createTmpCleanup({
      tmpRoot,
      extraStrayRoots,
      protectedPaths: [process.env.WHEELCHAIR_FULL_RUN_LOCK, process.env.WHEELCHAIR_BROWSER_WORKERS_DIR].filter(Boolean),
      staleMs: options.tmpStaleMs,
      managedGraceMs: options.tmpManagedGraceMs,
      log: error => this.log(error),
    });
    this.tmpSweepMs = parsePositiveMs(options.tmpSweepMs ?? process.env.WHEELCHAIR_TMP_SWEEP_MS, 900000, 2147483647);
    this.tryService = new TryService({ stateDir: this.stateDir, root: ROOT, projects: params => this.projects(params) });
    this.projectTools = createProjectTools({ commandAsync, stateDir: this.stateDir, wsl: () => !!this.win?.detected?.kernel });
    this.projectToolsLocks = new Map();
    this.sharedKeysPage = require('./lib/shared-keys-page').createSharedKeysPage({ stateDir: this.stateDir });
    this.sharedKeysLock = Promise.resolve();
    this.configPath = path.join(this.stateDir, 'machine.json');
    this.sessionsPath = path.join(this.stateDir, 'sessions.json');
    this.nativeOwners = new (require('./lib/native/owners').NativeOwners)(this);
    this.config = {};
    this.nativeStartupOptions = Object.keys(options).some(key => key.startsWith('native'));
    this.agentTransportLock = Promise.resolve();
    this.signInGeneration = new SignInGeneration(this.stateDir);
    this.asideTurns = new AsideTurns(this.stateDir, atomicWrite, accountDir, { scope: input => this.asideScope(input), gate: { enter: id => this.archiveConfirmed.enterAdmission(id), fenced: id => this.archiveFenced(id) }, admit: (input, dir) => this.admitSplit(input, dir, connectors.byProvider(input.provider)?.cli), problem: async cli => { await this.checkVersion(cli); const status = this.cliStatus(cli), manifest = connectors.manifest(cli); return status.installed ? status.problem : `${manifest.shortName || manifest.displayName} is not installed`; } });
    this.sessions = {};
    this.pasteSettleMs = options.pasteSettleMs ?? 50;
    const fastPaste = options.pasteSettleMs === 0;
    this.handoffSettleMs = options.handoffSettleMs ?? (fastPaste ? 0 : 1500);
    this.pasteLandTimeoutMs = options.pasteLandTimeoutMs ?? (fastPaste ? 50 : 3000);
    this.pasteStableMs = options.pasteStableMs ?? (fastPaste ? 0 : 150);
    this.pastePollMs = options.pastePollMs ?? (fastPaste ? 0 : 100);
    this.pendingPasteStuckGraceMs = options.pendingPasteStuckGraceMs ?? 120_000;
    this.submitVerifyTimeoutMs = options.submitVerifyTimeoutMs ?? 1000;
    this.submitVerifyPollMs = options.submitVerifyPollMs ?? 100;
    this.submitMaxRetries = options.submitMaxRetries ?? 2;
    this.cardTimeoutMs = options.cardTimeoutMs ?? 5000;
    this.syncCardTimeoutMs = options.syncCardTimeoutMs ?? 30000;
    this.idleTurnGraceMs = options.idleTurnGraceMs ?? 20_000;
    this.activity = new ActivityTracker({ sampleMs: options.activitySampleMs, idleMs: options.idleBackstopMs, settleMs: options.activitySettleMs, schedule: options.activitySchedule });
    this.submitQueues = new Map(); this.hookLocks = new Map(); this.submitting = new Set(); this.idleSince = new Map();
    this.pendingPastes = new Map(); this.pendingPasteMeta = new Map(); this.readyChecks = new Set();
    this.acceptedSubmits = new Map(); this.compactionWatchers = new Map();
    this.sessionWrites = Promise.resolve();
    this.managedTurnKey = null;
    this.managedTurnKeyPromise = null;
    this.toolRuns = new Map();
    this.projectToolsBoot = crypto.randomUUID();
    this.projectToolsState = new Map();
    this.projectToolsWrites = new Map();
    this.platform = process.platform;
    this.privateSecretSocket = options.privateSecretSocket || null;
    this.stepReads = new Map();
    this.internalAgentWatchers = new Map();
    this.codexStepChunkSize = options.codexStepChunkSize || 8 * 1024 * 1024;
    this.startingWorktrees = new Set();
    this.startingNames = new Map(); // name -> the start in progress, so a repeated start joins it
    this.startingMeta = new Map(); // name -> metadata for in-flight start identity checks
    this.cancelledStarts = new Set();
    this.retiredRestartsPath = path.join(this.stateDir, 'retired-restarts.json');
    this.retiredRestarts = new Map();
    this.successionPath = path.join(this.stateDir, 'lead-succession.json');
    this.successionAttempts = new Map();
    this.successionWrites = Promise.resolve();
    this.durableRetiredRestarts = new Set();
    this.retiredRestartWrites = Promise.resolve();
    this.retiredPersistInFlight = new Map();
    this.startingBranches = new Set(); // worker branches named by a start not yet recorded
    this.repoQueues = new Map(); // repo -> tail of its fetch-and-add chain; one git writer per repo at a time
    this.logins = {};
    this.server = null;
    this.retryWindow = Number(process.env.WHEELCHAIR_RETRY_WINDOW_MS || 90_000);
    this.retryDelay = Number(process.env.WHEELCHAIR_RETRY_DELAY_MS || 1_000);
    this.spoolInterval = Number(process.env.WHEELCHAIR_SPOOL_INTERVAL_MS || 5_000);
    this.previewTimeoutMs = PREVIEW_TIMEOUT_MS; // tests shorten it on the instance
    // Read this once, when this process is made.  A pull changes ROOT's HEAD but not
    // the JavaScript this service is executing.
    this.version = command('git', ['-C', this.root, 'rev-parse', 'HEAD']).stdout.trim();
    this.drains = new Map();
    this.pendingCardRelays = new Map();
    this.structuredOffsets = new Map();
    this.threadLocks = new Map();
    this.threadGitOperations = new Map();
    this.closingThreads = new Map();
    this.archiveMarkersPath = path.join(this.stateDir, 'archive-markers.json');
    this.archivingThreads = new Set();
    this.archivedThreads = new Set();
    this.archiveMarkerWrites = Promise.resolve();
    this.uploadRequests = new Map();
    this.options = options;
    this.comparison = require('./lib/comparison-runtime').createComparisonRuntime(this, { requestJson, commandAsync, hubHeader: HUB_HEADER });
    this.verifierReports = new VerifierReportLookup(this, { adapterFor: cli => adapters[cli] });
    this.sudo = new SudoRequests(this, atomicWrite, readJson, requestJson);
    this.writers = new WriterLedger({ file: path.join(this.stateDir, 'writer-ledger.json'), atomicWrite, readJson, scan: options.writerScan || createScanner().scan, log: error => this.log(error) });
    this.archiveConfirmed = new ArchiveConfirmed(this, { atomicWrite, readJson });
    this.commands = new CommandRequests(this, atomicWrite, readJson, requestJson);
    this.screens = new ScreenManager(this);
    this.win = new WinBridge(this, options.win || {});
    this.traceLogger = options.traceLogger || createAsyncTraceLogger();
    this.typing = createTerminalTyping(this, {
      transferForManualLocked: leadInput.transferForManualLocked && (session => leadInput.transferForManualLocked(this, session)),
      capturePane: (session, target) => {
        const args = ['capture-pane', '-p', ...(connectors.manifest(session.cli)?.joinPaneLines ? ['-J'] : []), '-t', target];
        const result = this.tmux(args);
        return result.ok ? scrubOutput(result.stdout) : null;
      },
    });
    this.leadTerminal = createLeadTerminalController({
      getSession: name => this.sessions[name] || null,
      getSessions: () => Object.values(this.sessions),
      getAdapter: cli => adapters[cli] || null,
      withSessionLock: (name, fn) => this.withSessionLock(name, fn),
      withHookLock: (name, fn) => this.withHookLock(name, fn),
      persistSessions: () => this.persistSessions(),
      pane: name => this.pane(name),
      tmux: args => this.tmux(args, { person: true }),
      archiveFenced: id => this.archiveFenced(id),
      emitEvent: ev => this.emitEvent(ev),
      hasSpooledEvent: id => this.hasSpooledEvent(id),
      checkFreshProviderRun: (session, intent) => this.checkFreshProviderRunForTerminal(session, intent),
      log: error => this.log(error),
    });
  }
  async listen() {
    await this.init();
    this.server = http.createServer((request, response) => this.handle(request, response));
    await new Promise((resolve, reject) => { this.server.once('error', reject); this.server.listen(this.config.port, this.config.host, resolve); });
    this.startingUp = false;
    // With port 0, sessions must be pointed at the port actually bound (not written to machine.json).
    this.config.port = this.server.address().port;
    // Spec "Machine service on the hub": spools are retried until the hub acknowledges them.
    this.comparison.wake();
    this.comparisonTimer = setInterval(() => {
      this.comparison.wake();
      this.verifierReports.tick().catch(() => this.log('verifier report source retry failed'));
    }, this.spoolInterval);
    this.comparisonTimer.unref();
    this.server.once('close', () => clearInterval(this.comparisonTimer));
    this.spoolTimer = setInterval(() => { for (const kind of ['events', 'cards', 'staged-clears']) this.drainSpool(kind).catch(error => this.log(error)); }, this.spoolInterval);
    this.spoolTimer.unref();
    this.structuredHookTimer = setInterval(() => {
      this.pollStructuredHooks().then(() => this.drainSpool('events')).catch(() => this.log('structured hook intake failed'));
    }, this.spoolInterval);
    this.structuredHookTimer.unref();
    this.server.once('close', () => clearInterval(this.structuredHookTimer));
    this.sudoTimer = setInterval(() => this.sudo.tick().catch(error => this.log(error)), Number(process.env.WHEELCHAIR_SUDO_POLL_MS || 2000));
    this.sudoTimer.unref();
    this.commandTimer = setInterval(() => this.commands.tick().catch(error => this.log(error)), Number(process.env.WHEELCHAIR_COMMAND_POLL_MS || process.env.WHEELCHAIR_SUDO_POLL_MS || 2000));
    this.commandTimer.unref();
    // Confirmed Archive resumes from its durable fence at start-up and on a bounded tick,
    // independent of any socket the hub holds open.
    this.archiveTimer = setInterval(() => this.archiveConfirmed.tick().catch(error => this.log(error)), Number(process.env.WHEELCHAIR_ARCHIVE_POLL_MS || 3000));
    this.archiveTimer.unref();
    this.server.once('close', () => clearInterval(this.archiveTimer));
    this.archiveConfirmed.tick().catch(error => this.log(error));
    this.server.once('close', () => {
      for (const watcher of this.internalAgentWatchers.values()) closeDiscovery(watcher).catch(error => this.log(error));
      this.internalAgentWatchers.clear();
    });
    this.server.once('close', () => { clearInterval(this.tmpCleanupTimer); clearInterval(this.spoolTimer); clearInterval(this.pollTimer); clearInterval(this.stepsTimer); clearInterval(this.kimiTimer); clearInterval(this.nativeTimer); clearInterval(this.trustTimer); clearInterval(this.sudoTimer); clearInterval(this.commandTimer); clearInterval(this.screenTimer); clearInterval(this.winTimer); clearInterval(this.win.healthTimer); clearInterval(this.agyToolsTimer); clearInterval(this.copyHashesTimer); this.screens.stopTimers(); for (const name of this.compactionWatchers.keys()) this.stopCompactionWatcher(name); });
    process.stdout.write(`machine service listening on ${this.config.host}:${this.config.port}\n`);
    await this.drainSpool('events'); await this.drainSpool('cards');
  }
}
installMethods(MachineService, [StateMethods, TmuxMethods, StartupMethods, CleanupMethods, UploadsMethods, SuccessionMethods, WorktreesMethods, ToolPrepRunsMethods, ComparisonLaunchMethods, StartMethods, LaunchMethods, SwitchMethods, AccountsMethods, StatusMethods, ReadinessMethods, TurnActivityMethods, CompactionMethods, MessageStartRecordsMethods, SubmitMethods, SubmitRecordsMethods, FollowUpdatesMethods, StopMethods, ArchiveMethods, TranscriptsMethods, SpoolMethods, VerifierStopsMethods, HooksMethods, GitMethods, HandoffMethods, UpdateMethods, RoutesMachineMethods, RoutesThreadsMethods, RoutesMethods, RoutesAgentMethods]);

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2));
  new MachineService(options).listen().catch(error => { process.stderr.write(`machine: ${error.message}\n`); process.exitCode = 1; });
}
module.exports = { MachineService, command, commandAsync, DEFAULT_STATE, normalizeGithubOrigin };
