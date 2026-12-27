#!/usr/bin/env node
'use strict';
const projectLead = require('./lib/project-lead');
const projectSetup = require('./lib/projects');
const multiRepo = require('./lib/multi-repo');
const planning = require('./lib/planning');
const { matches, idOnly, identity } = require('./lib/thread-branch');
const { wrapEntries, cacheKey } = require('./lib/win-tool-wrap');
const { TryService } = require('./lib/try');
const { providers, loadRecipes, homePath, installSource } = require('./lib/harness-recipes');
const harnessInstall = require('./lib/harness-install');
const { createProjectTools } = require('./lib/project-tools');
const folderTools = require('./lib/folder-tools');
const { toolEnv, runScript, installExitHandlers } = require('./lib/tool-run');
const { readSharedKeys } = require('./lib/shared-keys');
const sharedTools = require('./lib/shared-tools');
const { TOOL_ROLES, readProjectMcp, hasWindowsProgram, serverLabel } = require('./lib/project-mcp');
const { windowsTarget, rewriteUrl } = require('./lib/win-mark');
const { missingPrograms } = require('./lib/project-programs');
const { projectIdentity, readKeyStore, launchKeys, keyReferences, usableReason } = require('./lib/project-keys');
const leadInput = require('./lib/lead-input');
const ownPaste = require('./lib/own-paste');
const { createMessageStart, messageStartNow } = require('./lib/message-start');
const { createTerminalTyping } = require('./lib/terminal-typing');
const {
  createLeadTerminalController,
  getPublicMetadata: getTerminalPublicMetadata,
  PRIVATE_TERMINAL_FIELDS,
  isSessionEnrolled,
} = require('./lib/lead-terminal');

function stripAnsi(text) {
  return typeof text === 'string'
    ? text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g, '')
    : text;
}

/*
 * Wheelchair machine service.  The HTTP API is documented in machine/API.md.
 *
 * Spec citations: configuration, credentials, tmux ownership and readiness are
 * "Machine service on the hub"; transcript copies and worktrees are
 * "Branches and checkouts"; card delivery is "How the app reads and drives a
 * session".  Keep those contracts here instead of teaching callers tmux/git.
 */
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn, execFile } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { promisify, isDeepStrictEqual } = require('node:util');
const gitAsync = promisify(execFile);
const connectors = require('../connectors');
const COMPARISON_ROLES = new Set(['sub-lead', 'worker', 'verifier']);
const COMPARISON_TMUX_INSTANCE = 'WHEELCHAIR_COMPARISON_INSTANCE';
const COMPARISON_SCOPE_ENTERED = 'wheelchair entered tmux launch';
const { planState } = require('./lib/plan-revision.js');
const defaultAccount = cli => `default-${connectors.manifest(cli).provider}`;
const { scrubOutput, asyncStatus } = require('../connectors/common');
const listWords = items => items.slice(0, -1).join(', ') + ' or ' + items.at(-1);
const adapters = Object.fromEntries(connectors.list().map(m => [m.cli, connectors.machine(m.cli)]));
function machineKeyedTools(session) {
  const adapter = adapters[session.cli];
  return !!(TOOL_ROLES.has(session.role) && !session.assistant && !session.project_lead && !session.project_lead_helper
    && ((session.transport === 'native')
      || (adapter?.shellToolsOnly?.(session) && adapter?.keyedToolsByMachine?.(session))));
}
const { limitedUntil } = require('./lib/limits');
const { AsideTurns } = require('./lib/aside-turns');
const { SignInGeneration } = require('./lib/agy-sign-in');
const { SudoRequests } = require('./lib/sudo');
const { ArchiveConfirmed } = require('./lib/archive-confirmed');
const { WriterLedger, createScanner } = require('./lib/writer-ledger');
const { CommandRequests } = require('./lib/commands');
const { ScreenManager, screenTools } = require('./lib/screen');
const { WinBridge } = require('./lib/win');
const { pollSource: pollInternalAgentSource, closeDiscovery } = require('./lib/internal-agent-files');
const { createTmpCleanup, parsePositiveMs } = require('./lib/tmp-cleanup');
const { buildProgress } = require('./lib/build-progress');
const { nowIso, sanitizeIsoTimestamp, isTimingConsistent, sanitizeHookTiming, createAsyncTraceLogger } = require('./lib/hook-timing');
const branches = require('./lib/branches');
const { isTurnSuppressed, invalidateManagedTurn, hasActiveManagedState, managedSubmit, managedRecover, correlateGenuineHook } = require('./lib/managed-turns');
const { prepareStructuredCompletion, pollStructuredHooks, acknowledgeStructuredCompletion } = require('./lib/structured-turns');
const privateSecret = require('./lib/private-secret');
const { openUploadSource } = require('./lib/upload-source');
const { prepareWorkerResult, bindWorkerResult, workerRelay } = require('./lib/comparison-worker-results');
const { readCaptures } = require('./lib/upload-scope');
const { createVerifierReplacement } = require('./lib/verifier-replacement');
const { gatePath: verifierGatePath, readGate: readVerifierGate } = require('./lib/verifier-launch-gate');

const ROOT = path.resolve(__dirname, '..');
const updateGit = require('./update-runner');
const DEFAULT_STATE = path.join(os.homedir(), '.local', 'state', 'wheelchair');
const { VerifierReportLookup, verifierReportBinding, sameLaunch, syncReportDirectory, writeReportFile } = require('./lib/verifier-report-lookup');
const HUB_HEADER = 'x-wheelchair-machine-secret';
const TOKEN_HEADER = 'x-wheelchair-session-token';
const UPLOAD_LIMIT = 25 * 1024 * 1024;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
function threadName(id) { if (typeof id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(id) || id.includes('..')) die('invalid thread id'); return id; }
function uploadName(name) {
  const clean = String(name || '').replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
  const match = /^(.*)(\.[^.]{1,10})$/.exec(clean);
  const ext = match ? match[2] : '';
  const stem = (match ? match[1] : clean).slice(0, 100 - ext.length) || 'file';
  return stem + ext;
}

const PLAN_FILES = ['MAP.md', 'IDEA.md', 'PLAN.md'];
const validSlug = (slug) => typeof slug === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(slug) && slug !== '.' && slug !== '..';
const storedName = name => typeof name === 'string' && /^[0-9]+-[A-Za-z0-9._-]+$/.test(name);
const ARCHIVED_ARTIFACT = /^(artifacts|graphs)\/[A-Za-z0-9][A-Za-z0-9._-]*\.(json|html)$/;
async function planFiles(input, sessions = {}) {
  const { thread_id, project, default_branch, slug, action, file } = input;
  const validReadFile = PLAN_FILES.includes(file) || file === 'COMPLETION.md' || (typeof file === 'string' && ARCHIVED_ARTIFACT.test(file) && !file.includes('..'));
  if (typeof thread_id !== 'string' || !/^[0-9a-f]{12}$/.test(thread_id) || typeof project !== 'string' || !path.isAbsolute(project) || !['discover', 'list', 'read', 'check-mockups', 'read-mockup', 'read-worktree-plan'].includes(action)) die('invalid plan request');
  if (input.branch !== undefined && !matches(input.branch, thread_id)) die('invalid plan request');
  if (action === 'discover' && (typeof default_branch !== 'string' || !default_branch || default_branch.startsWith('-') || default_branch.includes('\0'))) die('invalid plan request');
  if (default_branch !== undefined && default_branch !== null && (typeof default_branch !== 'string' || !default_branch || default_branch.startsWith('-') || default_branch.includes('\0'))) die('invalid plan request');
  if (action !== 'discover' && !validSlug(slug)) die('invalid slug');
  if (action === 'read' && !validReadFile) die('invalid file');
  const mockupName = name => typeof name === 'string' && /^(artifacts|graphs)\/[A-Za-z0-9][A-Za-z0-9._-]*\.html$/.test(name) && !name.includes('..');
  if (input.commit !== undefined && (typeof input.commit !== 'string' || !/^[0-9a-f]{40}$/.test(input.commit))) die('invalid commit');
  if (input.revision !== undefined && input.revision !== true) die('invalid revision');
  if (action === 'check-mockups' && (!Array.isArray(input.files) || !input.files.length)) die('invalid files');
  if (action === 'read-mockup' && (!mockupName(file) || !['worktree', 'commit', 'branch'].includes(input.source))) die('invalid file or source');
  if (action === 'check-mockups') for (const name of input.files) if (!mockupName(name)) die(`invalid file: ${name}`);
  try { if (!(await fsp.stat(project)).isDirectory()) die('invalid project'); await fsp.stat(path.join(project, '.git')); } catch (error) { if (error.status) throw error; die('invalid project'); }
  const branch = input.branch === undefined ? idOnly(thread_id) : input.branch;
  const git = async (...args) => (await gitAsync('git', ['-C', project, ...args], { maxBuffer: 4 * 1024 * 1024 })).stdout;
  const missing = () => Object.assign(new Error('not found'), { status: 404 });
  try { await git('rev-parse', '--git-dir'); if (default_branch) await git('check-ref-format', '--branch', default_branch); } catch { die('invalid project or default branch'); }
  // Exact reads distinguish a missing source from a refused source and from
  // transient I/O failures, which must remain retryable by the caller.
  const exactResult = async (fn, errorMessage = 'exact mockup read failed') => {
    try { return { content: await fn() }; }
    catch (error) {
      if (error.exactAbsent) return { absent: true };
      if (error.exactUnsafe) return { unsafe: true };
      throw Object.assign(new Error(errorMessage), { status: 503 });
    }
  };
  const exactAbsent = () => Object.assign(new Error('absent'), { exactAbsent: true });
  const exactUnsafe = () => Object.assign(new Error('unsafe'), { exactUnsafe: true });
  const exactWorktree = async (name, { requireBranch = false } = {}) => {
    if (typeof input.worktree !== 'string' || !path.isAbsolute(input.worktree)) throw exactUnsafe();
    const root = await fsp.realpath(input.worktree).catch(error => { if (requireBranch && error.code === 'ENOENT') throw exactAbsent(); throw error; });
    if (requireBranch && root !== path.resolve(input.worktree)) throw exactUnsafe();
    const registered = Object.values(sessions).some(s => s.thread_id === thread_id && s.status !== 'stopped' && s.worktree === input.worktree);
    if (requireBranch || !registered) {
      const common = (await git('rev-parse', '--git-common-dir')).trim();
      const wt = async (...args) => (await gitAsync('git', ['-C', root, ...args])).stdout.trim();
      const wtCommon = await wt('rev-parse', '--git-common-dir');
      if (await fsp.realpath(path.resolve(project, common)) !== await fsp.realpath(path.resolve(root, wtCommon)) || await wt('branch', '--show-current') !== branch) throw exactUnsafe();
    }
    const parts = ['docs', 'plans', slug, ...name.split('/')];
    let target = root;
    let stat;
    for (const [i, part] of parts.entries()) {
      target = path.join(target, part);
      try { stat = await fsp.lstat(target); } catch (e) { if (e.code === 'ENOENT') throw exactAbsent(); throw e; }
      if (stat.isSymbolicLink() || (i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())) throw exactUnsafe();
    }
    const handle = await fsp.open(target, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || await fsp.realpath(target) !== target) throw exactUnsafe();
      if (opened.size > 2 * 1024 * 1024) throw Error('too large');
      const bytes = Buffer.alloc(opened.size + 1);
      let length = 0;
      while (length < bytes.length) { const r = await handle.read(bytes, length, bytes.length - length, length); if (!r.bytesRead) break; length += r.bytesRead; }
      if (length !== opened.size) throw Error('changed');
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
    } finally { await handle.close(); }
  };
  const worktreeRead = async name => {
    try {
      if (typeof input.worktree !== 'string' || !path.isAbsolute(input.worktree)) throw Error();
      const root = await fsp.realpath(input.worktree);
      const registered = Object.values(sessions).some(s => s.thread_id === thread_id && s.status !== 'stopped' && s.worktree === input.worktree);
      if (!registered) {
        const common = (await git('rev-parse', '--git-common-dir')).trim();
        const wt = async (...args) => (await gitAsync('git', ['-C', root, ...args])).stdout.trim();
        const wtCommon = await wt('rev-parse', '--git-common-dir');
        if (await fsp.realpath(path.resolve(project, common)) !== await fsp.realpath(path.resolve(root, wtCommon)) || await wt('branch', '--show-current') !== branch) throw Error();
      }
      const dir = path.join(root, 'docs', 'plans', slug, name.split('/')[0]);
      if (await fsp.realpath(dir) !== dir) throw Error();
      const target = await fsp.realpath(path.join(dir, name.split('/')[1]));
      if (path.dirname(target) !== dir) throw Error();
      const stat = await fsp.stat(target);
      if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw Error();
      return await fsp.readFile(target, 'utf8');
    } catch { throw Object.assign(new Error(`invalid or missing file: ${name}`), { status: action === 'check-mockups' ? 400 : 404 }); }
  };
  if (action === 'read-worktree-plan') return exactResult(() => exactWorktree('PLAN.md', { requireBranch: true }), 'exact worktree plan read failed');
  if ((action === 'check-mockups' && input.worktree !== undefined) || (action === 'read-mockup' && input.source === 'worktree')) {
    if (action === 'check-mockups') { for (const name of input.files) await worktreeRead(name); return { ok: true }; }
    if (input.exact === true) return exactResult(() => exactWorktree(file));
    return { content: await worktreeRead(file) };
  }
  if ((action === 'check-mockups' && !input.commit) || (action === 'read-mockup' && input.source === 'commit' && !input.commit)) die('invalid commit');
  try {
    let ref = input.commit || branch;
    try { await git('rev-parse', '--verify', `${ref}^{commit}`); }
    catch {
      if (input.commit || !['read', 'read-mockup'].includes(action)) throw missing();
      ref = `origin/${branch}`;
      await git('rev-parse', '--verify', `${ref}^{commit}`);
    }
    if (action === 'discover') {
      let base;
      try { base = (await git('merge-base', ref, `origin/${default_branch}`)).trim(); }
      catch { base = (await git('merge-base', ref, default_branch)).trim(); }
      const added = await git('diff', '--name-only', '--diff-filter=A', base, ref, '--', 'docs/plans');
      const existing = new Set((await git('ls-tree', '--name-only', base, 'docs/plans/')).split('\n').map(line => line.trim().split('/').pop()).filter(Boolean));
      const names = new Set();
      for (const line of added.split('\n')) { const match = line.match(/docs\/plans\/([^/]+)\//); if (match && !existing.has(match[1])) names.add(match[1]); }
      // The hub knows which plans belong to finished rounds, so it gets every new directory; `slug` serves older hubs.
      return { slug: names.size === 1 ? [...names][0] : null, slugs: [...names] };
    }
    const object = name => `${ref}:docs/plans/${slug}/${name}`;
    const eligible = async name => { try { return Number((await git('cat-file', '-s', object(name))).trim()) <= 2 * 1024 * 1024; } catch { return false; } };
    const mockupBlob = async name => {
      try {
        const entry = (await git('ls-tree', ref, '--', `docs/plans/${slug}/${name}`)).trim();
        if (!/^100(644|755) blob [0-9a-f]{40}\t/.test(entry) || !await eligible(name)) throw Error();
        return await git('show', object(name));
      } catch { throw Object.assign(new Error(`invalid or missing file: ${name}`), { status: action === 'check-mockups' ? 400 : 404 }); }
    };
    if (action === 'check-mockups') { for (const name of input.files) await mockupBlob(name); return { ok: true }; }
    if (action === 'read-mockup' && input.exact === true) return exactResult(async () => {
      const target = `docs/plans/${slug}/${file}`;
      const listed = await git('ls-tree', '-z', ref, '--', target);
      if (!listed) {
        const parts = target.split('/');
        for (let i = 1; i < parts.length; i++) {
          const parent = await git('ls-tree', '-z', ref, '--', parts.slice(0, i).join('/'));
          if (!parent) throw exactAbsent();
          if (!parent.startsWith('040000 tree ')) throw exactUnsafe();
        }
        throw exactAbsent();
      }
      const match = /^100(?:644|755) blob ([0-9a-f]+)\t([^\0]+)\0$/.exec(listed);
      if (!match || match[2] !== target) throw exactUnsafe();
      const size = Number((await git('cat-file', '-s', match[1])).trim());
      if (!Number.isSafeInteger(size) || size > 2 * 1024 * 1024) throw Error('invalid size');
      const { stdout } = await gitAsync('git', ['-C', project, 'cat-file', 'blob', match[1]], { maxBuffer: 2 * 1024 * 1024 + 1024, encoding: 'buffer' });
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout);
    });
    if (action === 'read-mockup') return { content: await mockupBlob(file) };
    if (action === 'read') { if (!await eligible(file)) throw missing(); return { content: await git('show', object(file)) }; }
    const checks = await Promise.all(PLAN_FILES.map(eligible));
    const files = PLAN_FILES.filter((_, i) => checks[i]);
    const content = files.includes('PLAN.md') ? await git('show', object('PLAN.md')) : '';
    // Additive: the committed plan revision, read from the same commit as the status above.
    if (input.revision === true) {
      const pinned = await planState(git, ref, slug);
      return { files, status: pinned.status, plan_head: pinned.head, plan_revision: pinned.revision };
    }
    return { files, status: content.match(/^status:\s*([^\s#]+)/m)?.[1] || null };
  } catch (error) { if (error.status) throw error; throw missing(); }
}

// Canonical identity shared by SSH and HTTPS GitHub origins.
function normalizeGithubOrigin(origin) {
  if (typeof origin !== 'string') return null;
  const match = /^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)([a-z0-9_.-]+)\/([a-z0-9_.-]+?)(?:\.git)?$/i.exec(origin);
  return match ? `github.com/${match[1]}/${match[2]}`.toLowerCase() : null;
}

// A refusal of the request itself: 400, so the hub and agents report it rather than retry.
function die(message) { throw Object.assign(new Error(message), { status: 400 }); }
function safeName(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(value) || value.includes('..')) die(`invalid ${label}`);
  return value;
}
function accountDir(dir, id) {
  if (dir === null || dir === undefined) return null;
  if (typeof dir !== 'string' || !dir.startsWith('~/')) die('invalid account dir');
  const expanded = path.resolve(os.homedir(), dir.slice(2));
  const base = path.join(os.homedir(), '.wheelchair', 'accounts');
  const name = path.basename(expanded);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name) || dir !== `~/.wheelchair/accounts/${name}` || expanded !== path.join(base, name) || (id && id !== name)) die('invalid account dir');
  return expanded;
}
function json(value) { return JSON.stringify(value); }
async function mkdir(dir, mode = 0o700) { await fsp.mkdir(dir, { recursive: true, mode }); }
async function atomicWrite(file, body, mode = 0o600) {
  await mkdir(path.dirname(file));
  const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await fsp.writeFile(temporary, body, { mode });
  await fsp.rename(temporary, file);
}
async function readJson(file, fallback) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}
// The base the hub sent for a checkout: the recorded one, else the choice for a first start.
function sentBase(source) {
  const value = source.default_branch || source.defaultBranch || source.base_branch || null;
  if (value !== null && typeof value !== 'string') die('invalid base branch');
  return value;
}
// `gh pr create` arguments aimed at the thread's base. Naming that branch is accepted once; another is refused.
function prBaseArgs(args, base) {
  const rest = [];
  const valued = /^(--(title|body|body-file|assignee|reviewer|label|project|milestone|template|head|repo|recover)|-[dfwe]*[tbFarlpmTHR])$/;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') { rest.push(...args.slice(i)); break; }
    if (valued.test(arg)) { rest.push(...args.slice(i, i + 2)); i++; continue; }
    const flag = /^(?:--base(?:=(.*))?|-([dfwe]*)B(?:=?(.+))?)$/s.exec(arg);
    if (!flag) { rest.push(arg); continue; }
    if ((flag[1] ?? flag[3] ?? args[++i]) !== base) die(`this thread's pull requests go to ${base}: use --base ${base} or leave --base out`);
    if (flag[2]) rest.push(`-${flag[2]}`);
  }
  return ['--base', base, ...rest];
}
function publicSession(record) {
  const copy = { ...record };
  delete copy.follow_update_recovery_stop;
  if (copy.native_initial_pending && copy.status === 'ready') copy.status = 'starting';
  delete copy.native_initial_pending;
  delete copy.replaced_checkout_from;
  for (const key of ['kimi_session_id', 'source_transcript', 'transcript_source', 'kimi_log_id', 'kimi_offset', 'kimi_last_turn', 'kimi_missing_since', 'internal_agent_files', 'managed_turn', 'accepted_submits', 'legacy_submit_attempts', 'protected_submit', 'protected_submits', 'follow_updates', 'source_effort', 'previous_pane', 'pane_baseline', 'pane_started_ms', 'structured_stops', 'structured_completions', 'startup_role_marker', 'lead_input', 'comparison_build', 'comparison_report', 'comparison_launch', 'comparison_instance', 'comparison_omission', 'comparison_capture_grant', 'comparison_capture_sources', 'comparison_source_exit_ms', 'verifier_replacement', 'recovery_replaces', 'comparison_recovery_stop', 'started_by_instance', 'dispatch_attempt_id', ...PRIVATE_TERMINAL_FIELDS]) delete copy[key];
  if (record.comparison_launch) { delete copy.token; delete copy.attempt_id; }
  return copy;
}
function paneSnapshot(record, cli, defaultAcct) {
  return {
    generation: record.pane_generation || 1,
    account: record.account || defaultAcct,
    account_dir: record.account_dir ?? null,
    codex_thread_id: record.codex_thread_id || null,
    source_transcript: record.source_transcript || null,
    usage_offset: record.usage_offset || 0,
    pane_baseline: record.pane_baseline ?? null,
    model: record.model ?? null,
    ...(record.model ? {} : { command: record.command }),
    effort: record.effort ?? null,
    source_effort: record.source_effort ?? null,
    hook_transport: record.hook_transport ?? null,
    startup_role_marker: record.startup_role_marker ?? null,
    cli,
  };
}
function isProtectedSubmit(session, adapter) {
  return session?.role === 'lead' && typeof adapter?.submissionBoundary === 'function';
}
function consumedStructuredSubmission(session, id, boundary, outcome) {
  if (session.hook_transport !== 'structured-stop' || outcome?.id !== id) return false;
  if (!(outcome.consumed || outcome.state === 'done' || outcome.state === 'aborted') || !boundary.turn_id) return false;
  const record = session.accepted_submits?.[id];
  if (record?.state === 'done' || record?.state === 'aborted') return false;
  if (record) {
    record.accepted = true;
    record.state = 'running';
    record.provider_turn_id = boundary.turn_id;
  }
  for (const tracked of [session.protected_submits?.[id], session.protected_submit]) {
    if (tracked?.id === id && tracked.state !== 'done' && tracked.state !== 'aborted') {
      tracked.turn_id = boundary.turn_id;
      tracked.state = 'running';
    }
  }
  return true;
}
function legacyAttempt(session, id) {
  return id && session.legacy_submit_attempts?.find(attempt => attempt.id === id);
}
function legacySubmission(attempt) {
  return {
    id: attempt.id,
    state: attempt.state === 'terminal_transferred' ? 'unknown' : 'pending',
    session_instance: attempt.session_instance,
    pane_generation: attempt.pane_generation,
    ...(attempt.state === 'terminal_transferred' ? { terminal_transferred: true } : {}),
  };
}
function legacyTransferResult(attempt) {
  return { ok: true, duplicate: true, submission: legacySubmission(attempt) };
}
function submitBinding(session) {
  return { session_instance: session.session_instance ?? null, pane_generation: session.pane_generation || 1 };
}
function sameSubmitBinding(session, binding) {
  return (session.session_instance ?? null) === binding.session_instance && (session.pane_generation || 1) === binding.pane_generation;
}
function textDigest(text) { return crypto.createHash('sha256').update(text).digest('hex'); }
// Positive proof that this exact input reached the tool, apart from the delivery verdict.
function submitEvidence(id) { return { submit_evidence: { id, kind: 'transcript' } }; }
function recordSessionSubmit(session, id, entry) {
  session.accepted_submits ||= {};
  session.accepted_submits[id] = entry;
  const keys = Object.keys(session.accepted_submits);
  while (keys.length > 20) delete session.accepted_submits[keys.shift()];
}
function command(program, args, options = {}, details = false) {
  const result = spawnSync(program, args, { encoding: 'utf8', ...options });
  // Optional commands (notably systemd-run and tailscale) may be absent.  Their
  // callers select the documented fallback instead of crashing the service.
  const output = result.error
    ? { ok: false, status: result.status ?? 127, stdout: result.stdout || '', stderr: result.stderr || result.error.message }
    : { ok: result.status === 0, status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
  if (details) { output.error = result.error; output.signal = result.signal || null; }
  return output;
}
// git refuses to commit when the machine has no user.name or user.email set ("empty ident
// name"). Fill only the missing ones for this one command; a configured identity is kept.
function gitIdentityArgs(cwd) {
  const value = (key) => { const r = command('git', ['-C', cwd, 'config', key]); return r.ok ? r.stdout.trim() : ''; };
  return [...(value('user.name') ? [] : ['-c', 'user.name=wheelchair']), ...(value('user.email') ? [] : ['-c', 'user.email=wheelchair@localhost'])];
}
// The same result as command(), without blocking the event loop: for anything slow (a git
// fetch can take many seconds), so /v1/status, hooks and other sessions keep being answered.
function commandAsync(program, args, options = {}) {
  return new Promise((resolve) => {
    let stdout = ''; let stderr = ''; let settled = false; let timer; let timedOut = false;
    const finish = (value) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const { timeout, onSpawn, ...spawnOptions } = options;
    let child;
    try { child = spawn(program, args, { ...spawnOptions, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (error) { return finish({ ok: false, status: 127, stdout: '', stderr: error.message }); }
    try { onSpawn?.(child); } catch { /* a recording failure never stops the command */ }
    if (timeout != null) timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeout);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => finish({ ok: false, status: 127, stdout, stderr: stderr || error.message }));
    child.on('close', (status, signal) => finish(timedOut ? { ok: false, status: null, stdout, stderr: `${stderr}\ntimed out after ${timeout / 1000}s`, timedOut: true } : { ok: status === 0, status, signal: signal || null, stdout, stderr }));
  });
}
// A new worktree has no installed packages (node_modules is never committed), so tests that
// read them fail there. Link each node_modules the clone has, next to a tracked package.json,
// into the worktree, and keep the links out of git status. Best effort: a start never fails here.
async function linkInstalledPackages(repo, worktree) {
  try {
    const listed = await commandAsync('git', ['-C', worktree, 'ls-files', '--', 'package.json', '*/package.json']);
    if (!listed.ok) return;
    const linked = [];
    for (const file of listed.stdout.split('\n').filter(Boolean)) {
      const dir = path.dirname(file);
      const source = path.join(repo, dir, 'node_modules'); const target = path.join(worktree, dir, 'node_modules');
      const stat = await fsp.stat(source).catch(() => null);
      if (!stat || !stat.isDirectory() || await fsp.lstat(target).catch(() => null)) continue;
      await fsp.symlink(source, target, 'dir');
      linked.push(dir === '.' ? '/node_modules' : `/${dir}/node_modules`);
    }
    if (!linked.length) return;
    // The ignore pattern `node_modules/` matches only directories, not a link, so name each link.
    const where = await commandAsync('git', ['-C', worktree, 'rev-parse', '--git-common-dir']);
    if (!where.ok) return;
    const exclude = path.join(path.resolve(worktree, where.stdout.trim()), 'info', 'exclude');
    const current = await fsp.readFile(exclude, 'utf8').catch(() => '');
    const lines = new Set(current.split('\n'));
    const missing = linked.filter((line) => !lines.has(line));
    if (!missing.length) return;
    await fsp.mkdir(path.dirname(exclude), { recursive: true });
    await fsp.appendFile(exclude, `${current && !current.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`);
  } catch { /* the session still starts; only these tests lack their packages */ }
}
const PERMISSION_MODES = { auto: 'auto', bypass: 'bypassPermissions' };
const CODEX_MODES = ['sandboxed', 'unrestricted'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const isSafeEffort = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(value);
const PREVIEW_TIMEOUT_MS = 60_000;
// A session's in-memory copy hashes are dropped when it stops or ends, or after this long without new lines.
const COPY_HASHES_IDLE_MS = 10 * 60_000;
const MAX_TRANSCRIPT_PROOFS = 2048;
const MAX_TRANSCRIPT_ENDS = 16;
const ROLE_CARDS = { lead: ['cards.md', 'cards-lead.md'], 'sub-lead': ['cards.md'], worker: ['cards.md'], mapper: ['cards.md'], designer: ['cards.md'], reviewer: [], verifier: [], researcher: [] };
const ROLE_REALISM = new Set(['lead', 'sub-lead', 'reviewer', 'verifier']);
const ROLE_REPO_LAW = new Set(['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']);
function composeRolePrompt(input) {
  const first = `Role: ${input.role}`;
  const drafting = planning.isPlanning(input);
  if (!drafting && input.role_prompt && !['assistant', 'project-lead'].includes(input.prompt_role)) return `${first}\n${input.role_prompt}`;
  const cards = ROLE_CARDS[input.role] || [];
  const header = cards.length ? 'Your role rules and card rules are below, already loaded: do not read these files again unless this text is no longer in your context.' : 'Your role rules are below, already loaded: do not read these files again unless this text is no longer in your context.';
  const read = file => fs.readFileSync(path.join(ROOT, 'protocol', 'app', file), 'utf8').trimEnd();
  const parts = [`${first}\n${header} \`<root>\` is \`${ROOT}\`.`, read(drafting ? 'planning-sub-lead.md' : `${['assistant', 'project-lead'].includes(input.prompt_role) ? input.prompt_role : input.role}.md`)];
  if (input.package_coordinator === true && input.role === 'lead' && !['assistant', 'project-lead'].includes(input.prompt_role)) parts.push(`--- coordinator.md ---\n${read('coordinator.md')}`);
  if (!['assistant', 'project-lead'].includes(input.prompt_role) && ROLE_REALISM.has(input.role)) parts.push(`--- realism.md ---\n${read('realism.md')}`);
  if (!['assistant', 'project-lead'].includes(input.prompt_role) && ROLE_REPO_LAW.has(input.role)) parts.push(`--- repo-law.md ---\n${read('repo-law.md')}`);
  for (const file of cards) parts.push(`--- ${file} ---\n${read(file)}`);
  const layers = typeof input.role_layers === 'string' ? input.role_layers.trim() : '';
  if (layers) parts.push(layers);
  if (drafting) {
    const members = Object.entries(input.input_members || {});
    parts.push(`Your snapshot is pinned at commit ${input.input_commit}.${members.length ? ` Repositories: ${members.map(([alias, sha]) => `${alias} at ${sha}`).join(', ')}.` : ''}`);
  }
  if (input.prompt_role === 'project-lead') parts.push(`Your project: ${input.project} on ${input.project_machine}, at ${input.project_dir}. Your read-only copy of it is ${input.project_lead_folder}. Your conversation ID is ${input.thread_id}.`);
  if (input.project_lead_helper === true) parts.push(`Your project is on ${input.project_machine}${input.project_dir ? `, at ${input.project_dir}` : ''}. Your read-only copy of it is ${input.project_lead_folder}.`);
  return parts.join('\n\n');
}
// Validates the optional start fields; returns the normalised ones.
function startOptions(input) {
  if (input.shared_tools !== undefined && (!input.shared_tools || typeof input.shared_tools !== 'object' || Array.isArray(input.shared_tools) || Object.keys(input.shared_tools).some(key => !['repo', 'candidates'].includes(key)) || typeof input.shared_tools.repo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.shared_tools.repo) || !Array.isArray(input.shared_tools.candidates) || !input.shared_tools.candidates.every(p => typeof p === 'string' && path.isAbsolute(p)))) die('invalid shared_tools');
  const mode = input.permission_mode === undefined || input.permission_mode === null ? 'bypass' : input.permission_mode;
  if (!Object.hasOwn(PERMISSION_MODES, mode)) die('permission_mode must be auto or bypass');
  const codexMode = input.codex_mode === undefined ? 'unrestricted' : input.codex_mode;
  if (!CODEX_MODES.includes(codexMode)) die('codex_mode must be sandboxed or unrestricted');
  if (input.effort !== undefined && input.effort !== null && !EFFORTS.includes(input.effort)) die(`effort must be one of ${EFFORTS.join(', ')}`);
  if (input.role_layers !== undefined && input.role_layers !== null && typeof input.role_layers !== 'string') die('role_layers must be text');
  const limit = input.compaction_limit ?? null, bounds = connectors.manifest(input.cli)?.settings?.compaction;
  if (limit !== null && (!bounds || !Number.isInteger(limit) || limit < bounds.min || limit > bounds.max)) die('invalid compaction_limit');
  return { permission_mode: mode, codex_mode: codexMode, effort: input.effort || null, compaction_limit: limit };
}
function shellQuote(value) { return `'${String(value).replace(/'/g, `'\\''`)}'`; }
function maybeTailscaleIp() {
  let program = 'tailscale';
  if (process.platform === 'darwin') {
    const found = (process.env.PATH || '').split(path.delimiter).some(dir => { try { fs.accessSync(path.join(dir || '.', program), fs.constants.X_OK); return true; } catch { return false; } });
    if (!found) program = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';
  }
  const result = command(program, ['ip', '-4']);
  return result.ok ? result.stdout.trim().split(/\s+/)[0] : '127.0.0.1';
}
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
function bodyOf(request, limit = Infinity) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0, done = false;
    request.on('data', chunk => { if (done) return; size += chunk.length; if (size > limit) { done = true; request.pause(); return reject(Object.assign(new Error('request too large'), { status: 413 })); } chunks.push(chunk); });
    request.on('end', () => {
      if (done) return;
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
    });
    request.on('error', reject);
    request.on('aborted', () => reject(new Error('request aborted')));
  });
}
function send(response, status, data) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(json(data));
}
function requestJson(urlText, method, headers, payload, timeout = 5000, raw = false, wallClock = false, signal = undefined) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlText);
    const transport = url.protocol === 'https:' ? https : http;
    const data = payload === undefined ? '' : raw ? payload : json(payload);
    let deadline, responseStarted = false;
    const request = transport.request(url, { method, timeout, signal, headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, response => {
      responseStarted = true;
      let answer = '';
      response.on('data', chunk => { answer += chunk; });
      let ended = false;
      response.on('end', () => { ended = true; resolve({ status: response.statusCode, body: answer }); });
      response.on('aborted', () => reject(new Error('response aborted')));
      response.on('error', reject);
      response.on('close', () => { if (!ended) reject(new Error('response closed before end')); });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
    if (wallClock) {
      deadline = setTimeout(() => request.destroy(new Error(responseStarted ? 'response timeout' : 'timeout')), timeout);
      request.on('close', () => clearTimeout(deadline));
    }
    request.end(data);
  });
}

const { ActivityTracker } = require('./lib/activity');

const INSTALL_POLL_MS = 1000;
const INSTALL_WAIT_LIMIT_MS = 45000;

class MachineService {
  async waitForHarnessInstall(provider) {
    const deadline = Date.now() + this.installWaitLimitMs;
    while (harnessInstall.state(provider).state === 'running' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, Math.min(INSTALL_POLL_MS, deadline - Date.now())));
    }
  }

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

  async hasSpooledEvent(deliveryId) {
    if (!deliveryId) return false;
    const dir = path.join(this.stateDir, 'spool', 'events');
    const files = await fsp.readdir(dir).catch(() => []);
    if (files.some(f => f.endsWith(`-${deliveryId}.json`))) return true;
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const item = await readJson(path.join(dir, file), null);
      if (item && item.delivery_id === deliveryId) return true;
    }
    return false;
  }

  async checkFreshProviderRunForTerminal(session, _intent) {
    if (!session) return null;
    const adapter = adapters[session.cli];
    const li = session.lead_input;
    let pane = null;
    try { pane = this.pane(session.name); } catch {}
    let pendingInputId = null;
    if (li?.receipts) {
      for (const rec of Object.values(li.receipts)) {
        if (!rec) continue;
        if (rec.disposition === 'pending' || rec.disposition === 'buffered' || rec.disposition === 'queued') {
          if (typeof adapter?.leadInputEvidence === 'function') {
            try {
              const ev = await adapter.leadInputEvidence(session, rec, pane);
              if (ev?.disposition === 'accepted' && ev.turn_state !== 'ended') {
                return {
                  status: 'active',
                  turn_id: ev.turn_id ?? rec.turn_id ?? `turn:${rec.id}`,
                  pending_input_id: null,
                };
              }
            } catch {}
          }
          pendingInputId ||= rec.id;
        }
      }
    }
    if (typeof adapter?.leadInputTurn === 'function' && pane !== null) {
      try {
        const turn = await adapter.leadInputTurn(session, pane, li || {});
        if (turn) {
          return {
            status: turn.turn_state === 'active' ? 'active' : (turn.turn_state === 'ended' ? 'ended' : 'unknown'),
            turn_id: turn.turn_id ?? null,
            pending_input_id: pendingInputId,
          };
        }
      } catch {}
    }
    return pendingInputId ? { pending_input_id: pendingInputId } : null;
  }

  getUnityPrep() {
    this.unityPrep ||= require('./lib/uvx-prep').createUnityPrep({ detected: this.win.detected, winEnv: this.win.winEnv });
    return this.unityPrep;
  }

  getUvxPrep(id, fetchArgs, label) {
    this.uvxPreps ||= new Map();
    if (!this.uvxPreps.has(id)) this.uvxPreps.set(id, require('./lib/uvx-prep').createUvxPrep({ detected: this.win.detected, winEnv: this.win.winEnv, fetchArgs, label }));
    return this.uvxPreps.get(id);
  }

  async withThreadLock(id, fn) {
    this.threadLocks ||= new Map();
    const previous = this.threadLocks.get(id);
    let release;
    const current = new Promise(resolve => { release = resolve; });
    this.threadLocks.set(id, current);
    if (previous) await previous;
    try { return await fn(); } finally {
      release();
      if (this.threadLocks.get(id) === current) this.threadLocks.delete(id);
    }
  }
  async persistArchiveMarkers() {
    const write = () => atomicWrite(this.archiveMarkersPath, `${json({ archiving: [...this.archivingThreads], archived: [...this.archivedThreads] })}\n`);
    const pending = this.archiveMarkerWrites.then(write, write);
    this.archiveMarkerWrites = pending.catch(() => {});
    return pending;
  }
  async persistSuccession() {
    const write = () => atomicWrite(this.successionPath, `${json([...this.successionAttempts.values()])}\n`);
    const pending = this.successionWrites.then(write, write);
    this.successionWrites = pending.catch(() => {});
    await pending;
  }
  archiveInputClosed(threadId) {
    return this.archiveFenced(threadId) || this.closingThreads.has(threadId)
      || this.archivingThreads.has(threadId) || this.archivedThreads.has(threadId);
  }
  assertSuccessionOpen(threadId) {
    if (this.archiveInputClosed(threadId)) {
      throw Object.assign(new Error('thread is archiving'), { status: 409 });
    }
  }
  assertSuccessionInput(session) {
    if (session.idle_start) this.assertSuccessionOpen(session.thread_id);
    if (session.idle_start && this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.aborted) throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
    if (session.idle_start && !session.succession_activated && this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.sessions?.[session.name] !== 'activated') throw Object.assign(new Error('succession candidate not activated'), { status: 409 });
    for (const attempt of this.successionAttempts?.values() || []) {
      if (!attempt.aborted && attempt.thread_id === session.thread_id && ['fencing', 'fenced'].includes(attempt.sessions?.[session.name])) {
        throw Object.assign(new Error('succession fence'), { status: 409 });
      }
    }
  }
  async succession(name, input, { requestUrl } = {}) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    if (!input || !['fence', 'release', 'activate', 'abort', 'status'].includes(input.action) || typeof input.attempt_id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(input.attempt_id)) die('invalid succession body');
    const threadId = threadName(input.thread_id);
    const matchesThread = item => !item || (item.thread_id === threadId && item.role === 'lead');
    if (!matchesThread(this.sessions[name]) || !matchesThread(this.startingMeta.get(name))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
    const done = requestUrl && input.action !== 'status' ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
    try {
      return await this.applySuccession(name, input, threadId);
    } finally { done?.(); }
  }
  async applySuccession(name, input, threadId) {
    const key = `${threadId}\0${input.attempt_id}`;
    const result = await this.withThreadLock(`succession:${key}`, () => this.withSessionLock(name, () => this.withHookLock(name, async () => {
      let record = this.successionAttempts.get(key);
      const session = this.sessions[name];
      const starting = this.startingMeta.get(name);
      if ((session && (session.thread_id !== threadId || session.role !== 'lead')) || (starting && (starting.thread_id !== threadId || starting.role !== 'lead'))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      const state = record?.aborted ? 'aborted' : record?.sessions?.[name] || 'none';
      if (input.action === 'status' || (record?.aborted && input.action === 'release')) return { state };
      if (record?.aborted && input.action !== 'abort') throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
      const ensureRecord = () => {
        if (record) return;
        record = { thread_id: threadId, attempt_id: input.attempt_id, sessions: {} };
        this.successionAttempts.set(key, record);
        while (this.successionAttempts.size > 200) this.successionAttempts.delete(this.successionAttempts.keys().next().value);
      };
      if (input.action === 'fence') {
        if (state === 'released' || state === 'activated') throw Object.assign(new Error('succession attempt released'), { status: 409 });
        if (!session) throw Object.assign(new Error('session not found'), { status: 404 });
        if (state !== 'fenced') {
          const li = session.lead_input;
          const unsettled = leadInput.hasUnsettledLeadInput(session) || Object.values(li?.receipts || {}).some(r => r && (r.disposition === 'unknown' || (r.disposition === 'accepted' && !r.no_completion_due && !r.completion_applied)));
          if (unsettled || session.turn_active || li?.active_turn_id || session.managed_turn?.in_flight || this.submitting?.has(name) || this.pendingPastes?.get(name) || session.active_switch || session.compacting) return { state: 'busy', reason: 'lead input or turn unsettled' };
          if (session.transport === 'native') {
            // Abort is addressed to the candidate. Remember which runner to
            // release even if the machine dies before the socket reply.
            ensureRecord();
            record.sessions[name] = 'fencing';
            await this.persistSuccession();
          }
          try {
            if (session.transport === 'native') await this.nativeOwners.succession(session, input.attempt_id, true);
            else await this.assertProtectedIdle(session, adapters[session.cli]);
          } catch (error) {
            if (session.transport === 'native' && error.message === 'session busy') {
              delete record.sessions[name];
              await this.persistSuccession();
            }
            return { state: 'busy', reason: 'session not idle' };
          }
          record = this.successionAttempts.get(key);
          if (record?.aborted) throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
          if (record?.sessions?.[name] === 'released') throw Object.assign(new Error('succession attempt released'), { status: 409 });
        }
      }
      if (input.action === 'abort') {
        for (const [predecessor, phase] of Object.entries(record?.sessions || {})) {
          const prior = this.sessions[predecessor];
          if (prior?.transport === 'native' && prior.thread_id === threadId && ['fencing', 'fenced'].includes(phase)) {
            await this.nativeOwners.succession(prior, input.attempt_id, false);
          }
        }
      }
      if (session?.transport === 'native' && input.action === 'release') {
        await this.nativeOwners.succession(session, input.attempt_id, false);
      }
      if (input.action === 'activate' && (!session || !session.idle_start || session.restart_attempt !== input.attempt_id)) throw Object.assign(new Error('session is not the succession candidate'), { status: 409 });
      // Lock acquisition and the predecessor's idle probe can outlast fence admission.
      if (input.action !== 'abort') this.assertSuccessionOpen(threadId);
      ensureRecord();
      if (input.action === 'abort') record.aborted = true;
      else record.sessions[name] = { fence: 'fenced', release: 'released', activate: 'activated' }[input.action];
      await this.persistSuccession();
      if (input.action === 'activate') {
        this.assertSuccessionOpen(threadId);
        session.succession_activated = true;
        await this.persistSessions();
      }
      return { state: input.action === 'abort' ? 'aborted' : record.sessions[name], ...(input.action === 'fence' ? { pane_generation: session.pane_generation || 1 } : {}) };
    })));
    if (input.action === 'abort') {
      const session = this.sessions[name], starting = this.startingMeta.get(name);
      if ((!session && !starting) || (session?.idle_start && session.restart_attempt === input.attempt_id) || (starting?.restart_attempt === input.attempt_id)) {
        await this.restartSession(name, { action: 'retire', thread_id: threadId, restart_attempt: input.attempt_id });
      }
    }
    if (input.action === 'fence' && result.state === 'fenced') {
      // Do not wait for a hung hub response: the files and in-flight relays below
      // remain pending until the hub acknowledges them. A later fence retries.
      Promise.all([this.drainSpool('cards'), this.drainSpool('events')]).catch(error => this.log(error));
      const dir = path.join(this.stateDir, 'spool', 'cards');
      const files = await fsp.readdir(dir).catch(() => []);
      const cards = await Promise.all(files.filter(f => f.endsWith('.json')).map(f => readJson(path.join(dir, f), null)));
      const pending = new Set(cards.filter(card => card?.session === name && card.thread_id === threadId).map(card => card.delivery_id));
      for (const relay of this.pendingCardRelays.values()) if (relay.session === name && relay.thread_id === threadId) pending.add(relay.delivery_id);
      result.cards_pending = pending.size;
    }
    return result;
  }
  async persistRetiredRestarts() {
    const write = async () => {
      const entries = [...this.retiredRestarts.entries()];
      await atomicWrite(this.retiredRestartsPath, `${json(entries.map(([, value]) => value))}\n`);
      for (const [key] of entries) this.durableRetiredRestarts.add(key);
    };
    const pending = this.retiredRestartWrites.then(write, write);
    this.retiredRestartWrites = pending.catch(() => {});
    return pending;
  }
  retireKey(name, threadId, attempt) { return `${name}\0${threadId}\0${attempt}`; }
  isRetiredStart(name, threadId, attempt) { return Boolean(attempt && this.retiredRestarts.has(this.retireKey(name, threadId, attempt))); }
  isDurablyRetired(name, threadId, attempt) { return Boolean(attempt && this.durableRetiredRestarts.has(this.retireKey(name, threadId, attempt))); }
  async ensureRetiredPersisted(key) {
    if (this.durableRetiredRestarts.has(key)) return;
    const inFlight = this.retiredPersistInFlight.get(key);
    if (inFlight) { await inFlight; return; }
    const pending = (async () => {
      if (this.durableRetiredRestarts.has(key)) return;
      await this.persistRetiredRestarts();
      this.durableRetiredRestarts.add(key);
    })();
    this.retiredPersistInFlight.set(key, pending);
    try { await pending; } finally {
      if (this.retiredPersistInFlight.get(key) === pending) this.retiredPersistInFlight.delete(key);
    }
  }
  async reserveUpload(id, name) {
    const dir = path.join(this.stateDir, 'uploads', threadName(id));
    await mkdir(dir);
    const entries = await fsp.readdir(dir);
    entries.push(...await fsp.readdir(path.join(this.stateDir, 'kept', id)).catch(error => { if (error.code === 'ENOENT') return []; throw error; }));
    let n = entries.reduce((max, entry) => Math.max(max, Number(/^(\d+)-/.exec(entry)?.[1] || 0)), 0) + 1;
    for (;;) {
      const target = path.join(dir, `${n}-${uploadName(name)}`);
      try {
        // Temporary names are outside the public stored-basename namespace.
        const temporary = path.join(dir, `.upload-${crypto.randomUUID()}.part`);
        const file = await fsp.open(temporary, 'wx', 0o600);
        try { await fsp.access(target); await file.close(); await fsp.unlink(temporary); n++; continue; }
        catch (error) { if (error.code !== 'ENOENT') { await file.close(); await fsp.unlink(temporary); throw error; } }
        return { target, temporary, file };
      } catch (error) { if (error.code !== 'EEXIST') throw error; n++; }
    }
  }
  // vouched: the hub has checked the thread is open with a live lead (which may still be waiting
  // for room or starting, with no session here yet), so only closing or archived threads are
  // refused. Archive removes the files like any other.
  async upload(id, name, request, vouched) {
    threadName(id);
    const requests = this.uploadRequests.get(id) || new Set();
    this.uploadRequests.set(id, requests);
    requests.add(request);
    try {
      return await this.withThreadLock(id, async () => {
        const lead = Object.values(this.sessions).some(s => s.thread_id === id && s.role === 'lead' && !s.archived_pending && s.status !== 'stopped');
        if (this.closingThreads.has(id) || this.archivedThreads.has(id) || !(vouched || lead)) throw Object.assign(new Error('thread is not writable'), { status: 409 });
        const { target, temporary, file } = await this.reserveUpload(id, name);
        try {
          let size = 0;
          for await (const chunk of request.iterator({ destroyOnReturn: false })) {
            if (this.closingThreads.has(id)) throw Object.assign(new Error('thread is closing'), { status: 409 });
            size += chunk.length;
            if (size > UPLOAD_LIMIT) { request.pause(); throw Object.assign(new Error('file exceeds 25 MB'), { status: 413 }); }
            await file.writeFile(chunk);
          }
          if (this.closingThreads.has(id)) throw Object.assign(new Error('thread is closing'), { status: 409 });
          await file.close();
          await fsp.rename(temporary, target);
          return target;
        } catch (error) {
          await file.close().catch(() => {});
          await fsp.unlink(temporary).catch(() => {});
          if (this.closingThreads.has(id)) throw Object.assign(new Error('thread is closing'), { status: 409 });
          throw error;
        }
      });
    } finally {
      requests.delete(request);
      if (!requests.size) this.uploadRequests.delete(id);
    }
  }
  validateUploadSelection(files) {
    if (!Array.isArray(files) || files.length < 1 || files.length > 100 || files.some(name => !storedName(name) || name.length > 255)) die('invalid upload selection');
  }
  async requireCompletedHandoff(id, name) {
    if (!name.startsWith('0-wc-handoff-')) return;
    const match = /^0-wc-handoff-([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})-/.exec(name);
    const record = match && await readJson(path.join(this.stateDir, 'upload-handoffs', match[1], 'record.json'), null);
    if (!record?.complete || record.request?.target_thread_id !== id || !Array.isArray(record.files) || !record.files.some(item => item.file === name && item.path === path.join(this.stateDir, 'uploads', id, name))) throw Object.assign(new Error('not found'), { status: 404 });
  }
  async openStoredUpload(id, name) {
    await this.requireCompletedHandoff(id, name);
    const dir = path.join(this.stateDir, 'uploads', id), source = path.join(dir, name);
    let st;
    try { st = await fsp.lstat(source); } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw Object.assign(new Error(`upload not found: ${name}`), { status: 404 });
      throw error;
    }
    if (!st.isFile() || st.isSymbolicLink()) throw Object.assign(new Error(`unsafe upload: ${name}`), { status: 422 });
    return openUploadSource({ sourcePath: source, stateDir: this.stateDir, sessionRoots: [dir], allowedRoots: [dir], maxBytes: UPLOAD_LIMIT, credentialPaths: this.uploadCredentialPaths() });
  }
  async resolveUploads(input) {
    const id = threadName(input.thread_id); this.validateUploadSelection(input.files);
    const leave = this.archiveConfirmed.enterAdmission(id);
    try { return await this.withThreadLock(id, async () => {
      if (this.archiveInputClosed(id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      const files = [];
      for (const name of input.files) {
        const opened = await this.openStoredUpload(id, name);
        try { files.push({ file: name, path: path.join(this.stateDir, 'uploads', id, name) }); } finally { await opened.handle.close(); }
      }
      if (this.archiveInputClosed(id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      return { files };
    }); } finally { leave(); }
  }
  async handoffUploads(input) {
    const source = threadName(input.source_thread_id), target = threadName(input.target_thread_id);
    this.validateUploadSelection(input.files);
    if (typeof input.operation_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.operation_id) || typeof input.message !== 'string') die('invalid handoff');
    const request = { source_thread_id: source, target_thread_id: target, operation_id: input.operation_id, message: input.message, files: input.files };
    const journal = path.join(this.stateDir, 'upload-handoffs', input.operation_id.toLowerCase());
    const staging = path.join(this.stateDir, 'uploads', target, `.handoff-${input.operation_id.toLowerCase()}`);
    return this.withThreadLock(`\0handoff:${input.operation_id.toLowerCase()}`, async () => {
      let record = await readJson(path.join(journal, 'record.json'), null);
      if (record && JSON.stringify(record.request) !== JSON.stringify(request)) throw Object.assign(new Error('handoff operation payload changed'), { status: 409 });
      if (record?.complete) return { files: record.files };
      const leaves = [];
      try {
        for (const id of [...new Set([source, target])]) leaves.push(this.archiveConfirmed.enterAdmission(id));
        const ids = [...new Set([source, target])].sort();
        const locked = async index => index === ids.length ? execute() : this.withThreadLock(ids[index], () => locked(index + 1));
        const execute = async () => {
          const check = () => { if (this.archiveInputClosed(source) || this.archiveInputClosed(target)) throw Object.assign(new Error('thread is archiving'), { status: 409 }); };
          check();
          if (!record) {
            await mkdir(journal);
            record = { request, staged: false };
            await atomicWrite(path.join(journal, 'record.json'), json(record));
          }
          if (!record.staged) {
            const files = [];
            await mkdir(staging);
            for (let i = 0; i < input.files.length; i++) {
              check(); const opened = await this.openStoredUpload(source, input.files[i]);
              try {
                const data = Buffer.alloc(Number(opened.stat.size) + 1);
                let size = 0;
                while (size < data.length) {
                  const { bytesRead } = await opened.handle.read(data, size, data.length - size, size);
                  if (!bytesRead) break;
                  size += bytesRead;
                }
                if (BigInt(size) !== opened.stat.size) throw Object.assign(new Error('upload changed during read'), { status: 422 });
                const bytes = data.subarray(0, size);
                const name = `0-wc-handoff-${input.operation_id.toLowerCase()}-${i}-${uploadName(input.files[i].replace(/^\d+-/, ''))}`;
                const stage = path.join(staging, `stage-${i}`);
                await atomicWrite(stage, bytes);
                files.push({ file: name, path: path.join(this.stateDir, 'uploads', target, name), hash: crypto.createHash('sha256').update(bytes).digest('hex') });
              } finally { await opened.handle.close(); }
            }
            check(); record = { request, staged: true, files };
            await atomicWrite(path.join(journal, 'record.json'), json(record));
          }
          check(); await mkdir(path.join(this.stateDir, 'uploads', target));
          for (let i = 0; i < record.files.length; i++) {
            check(); const item = record.files[i], stage = path.join(staging, `stage-${i}`);
            try {
              const st = await fsp.lstat(item.path);
              if (!st.isFile() || st.isSymbolicLink() || st.size > UPLOAD_LIMIT || crypto.createHash('sha256').update(await fsp.readFile(item.path)).digest('hex') !== item.hash) throw Object.assign(new Error('handoff destination collision'), { status: 409 });
            } catch (error) {
              if (error.code !== 'ENOENT') throw error;
              const part = path.join(staging, `publish-${crypto.randomUUID()}`);
              try {
                await fsp.copyFile(stage, part, fs.constants.COPYFILE_EXCL);
                await fsp.rename(part, item.path);
              } finally { await fsp.unlink(part).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
            }
          }
          check();
          record = { request, complete: true, files: record.files.map(({ file, path: p }) => ({ file, path: p })) };
          await atomicWrite(path.join(journal, 'record.json'), json(record));
          await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
          return { files: record.files };
        };
        return await locked(0);
      } finally { for (const leave of leaves.reverse()) leave(); }
    });
  }
  // Capture authority comes only from machine-owned session records.
  uploadCaptureSources(agent) {
    const records = [agent, ...Object.values(this.sessions).filter(s => s.thread_id === agent.thread_id
      && s.started_by === agent.name && s.started_by_instance === agent.session_instance && ['worker', 'verifier'].includes(s.role))];
    for (const source of agent.comparison_capture_sources || []) {
      const current = this.sessions[source.name];
      if (current && current.thread_id === agent.thread_id && current.session_instance === source.session_instance) records.push(current);
    }
    return records.filter(s => s.session_instance).flatMap(s => readCaptures(this.stateDir, s));
  }
  uploadCredentialPaths() {
    const credentials = [typeof this.config.secret_file === 'string' && this.config.secret_file ? path.resolve(this.config.secret_file) : null, ...Object.values(this.sessions).map(s => s.account_dir)];
    for (const adapter of Object.values(adapters)) {
      if (adapter.usual) credentials.push(adapter.usual());
      credentials.push(...Object.values(adapter.loginEnv(null) || {}));
    }
    return credentials.filter(p => typeof p === 'string' && path.isAbsolute(p));
  }
  async openCardSource(agent, sourcePath, image) {
    const credentials = this.uploadCredentialPaths();
    const roots = [path.join(this.stateDir, 'worktrees'), agent.worktree, ...Object.values(agent.repos || {}).map(r => r.worktree)].filter(Boolean);
    try {
      return await openUploadSource({ sourcePath, stateDir: this.stateDir, image, maxBytes: UPLOAD_LIMIT,
        sessionRoots: roots, captureRecords: this.uploadCaptureSources(agent),
        ...(agent.project_lead || agent.transport === 'native' ? { allowedRoots: [agent.worktree] } : {}),
        allowCapturedImage: agent.transport === 'native' && agent.role === 'sub-lead' && !!agent.comparison_build,
        credentialPaths: credentials });
    } catch (error) {
      if (agent.project_lead) throw Object.assign(new Error('a project lead can only send files from its own folder'), { status: 403 });
      throw Object.assign(new Error(image ? 'source refused' : 'file is inside the wheelchair state folder'), { status: 422 });
    }
  }
  async openAttachmentSource(agent, sourcePath) {
    const selection = require('./lib/native/selection');
    const owner = this.nativeOwners?.owners.get(agent.name);
    const current = selection.commandAccess(this.options, { ...agent, project: agent.native_project });
    const saved = owner?.commandAccess ?? (owner?.coordinatorShell ? 'full' : null);
    if (agent.transport !== 'native' || !current || saved !== current || !this.nativeOwners.matches(owner, agent)
        || !this.isAgentLive(agent) || !selection.groupBinding(this.options, agent)) return null;
    const roots = [...(agent.repos ? Object.values(agent.repos).map(r => r.worktree) : [agent.worktree]),
      this.tmpCleanup.sessionDir(agent.name)].filter(Boolean);
    return openUploadSource({ sourcePath, stateDir: this.stateDir, image: true, maxBytes: UPLOAD_LIMIT,
      sessionRoots: roots, allowedRoots: roots, captureRecords: this.uploadCaptureSources(agent),
      allowCapturedImage: agent.role === 'sub-lead' && !!agent.comparison_build,
      credentialPaths: this.uploadCredentialPaths() });
  }
  async authorizeSpecialAttachment(agent, targetThreadId, canonicalPath) {
    if (!this.config.hub_url) throw Object.assign(new Error('hub unavailable'), { status: 503 });
    const relayPath = agent.project_lead ? 'project-lead' : 'assistant';
    let relay;
    try {
      relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${relayPath}`, 'POST',
        { [HUB_HEADER]: await this.secret() }, { action: 'thread', thread: targetThreadId, calling_session: agent.name }, 10000);
    } catch {
      throw Object.assign(new Error('hub unavailable'), { status: 503 });
    }
    if (relay.status !== 200) throw Object.assign(new Error('attachment not authorized'), { status: 403 });
    let parsed;
    try { parsed = JSON.parse(relay.body || '{}'); } catch { throw Object.assign(new Error('hub returned invalid JSON'), { status: 502 }); }
    if (parsed.stub === true) {
      const allowed = Array.isArray(parsed.attachments) && parsed.attachments.some(p => typeof p === 'string' && path.resolve(p) === canonicalPath);
      if (!allowed) throw Object.assign(new Error('attachment not listed on stub'), { status: 403 });
    }
  }
  async readAttachment(agent, input) {
    return require('./lib/native/attachments').readAttachment(this, agent, input);
  }
  async copyCardSource(agent, input, image) {
    return this.withThreadLock(agent.thread_id, async () => {
      const current = this.sessions[agent.name];
      if (!current || current.session_instance !== agent.session_instance || current.archived_pending || current.status === 'stopped' || this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('session is not writable'), { status: 409 });
      const label = image ? 'image' : 'file';
      if (typeof input.path !== 'string' || !path.isAbsolute(input.path)) throw Object.assign(new Error(label + ' path must be absolute'), { status: 422 });
      if (image && !IMAGE_TYPES[path.extname(input.path).toLowerCase()]) throw Object.assign(new Error('unsupported image extension'), { status: 422 });
      let before;
      try { before = await (image || current.project_lead ? fsp.stat(input.path) : fsp.lstat(input.path)); }
      catch { throw Object.assign(new Error(label + ' does not exist'), { status: 422 }); }
      if (!before.isFile()) throw Object.assign(new Error(label + ' is not a regular file'), { status: 422 });
      if (before.size > UPLOAD_LIMIT) throw Object.assign(new Error(label + ' exceeds 25 MB'), { status: 422 });
      const opened = await this.openCardSource(current, input.path, image);
      let target, temporary, file;
      try {
        if (this.options.afterUploadOpen) await this.options.afterUploadOpen();
        ({ target, temporary, file } = await this.reserveUpload(agent.thread_id, path.basename(input.path)));
        await pipeline(opened.handle.createReadStream({ autoClose: false }), file.createWriteStream());
        if (this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
        await fsp.rename(temporary, target);
      } catch (error) {
        if (file) await file.close().catch(() => {});
        if (temporary) await fsp.unlink(temporary).catch(() => {});
        throw error;
      } finally { await opened.handle.close().catch(() => {}); }
      if (image) return { ...input, path: target };
      return { kind: 'file', path: target, title: input.title, name: uploadName(path.basename(input.path)), size: Number(opened.stat.size) };
    });
  }
  async copyImage(agent, input) {
    if (this.options.beforeImageLock) await this.options.beforeImageLock();
    return this.copyCardSource(agent, input, true);
  }
  async copyFile(agent, input) { return this.copyCardSource(agent, input, false); }
  async init() {
    this.startingUp = true;
    await mkdir(this.stateDir);
    const toolsDir = path.join(this.stateDir, 'project-tools');
    try { for (const name of await fsp.readdir(toolsDir)) if (name.endsWith('.tmp')) await fsp.unlink(path.join(toolsDir, name)).catch(error => this.log(error)); } catch (error) { if (error.code !== 'ENOENT') this.log(error); }
    this.config = await readJson(this.configPath, {});
    this.options = require('./lib/native/selection').configured(this.config.native_runtime, this.options);
    this.config.host = this.options.host || this.config.host || maybeTailscaleIp();
    // Port 0 (any free port, used by tests) is a real choice, not a fallback to 7374.
    const given = value => value !== undefined && value !== null && value !== '';
    this.config.port = Number([this.options.port, this.config.port].find(given) ?? 7374);
    if (this.options.hubUrl) this.config.hub_url = this.options.hubUrl;
    if (this.options.secretFile) this.config.secret_file = this.options.secretFile;
    await atomicWrite(this.configPath, `${json(this.config)}\n`);
    await this.asideTurns.load();
    await this.sudo.load();
    await this.commands.load();
    this.sessions = await readJson(this.sessionsPath, {});
    let backfilledInstances = false;
    for (const s of Object.values(this.sessions)) {
      if (s && !s.session_instance) { s.session_instance = crypto.randomUUID(); backfilledInstances = true; }
    }
    // Bind pre-upgrade children only when the saved lifetimes prove they belong to
    // this exact starter instance. Ambiguous names do not confer authority.
    for (const child of Object.values(this.sessions)) {
      if (!child || child.started_by_instance || !child.started_by || !['worker', 'verifier'].includes(child.role)) continue;
      const parent = this.sessions[child.started_by];
      const born = Date.parse(child.created_at), start = Date.parse(parent?.created_at), end = parent?.stopped_at ? Date.parse(parent.stopped_at) : Infinity;
      if (parent && parent.thread_id === child.thread_id && parent.session_instance && Number.isFinite(born)
        && Number.isFinite(start) && born >= start && born <= end) {
        child.started_by_instance = parent.session_instance;
        backfilledInstances = true;
      }
    }
    if (backfilledInstances) await this.persistSessions();
    const succession = await readJson(this.successionPath, []);
    this.successionAttempts = new Map((Array.isArray(succession) ? succession : []).filter(r => r && r.thread_id && r.attempt_id).map(r => [`${r.thread_id}\0${r.attempt_id}`, r]));
    const markers = await readJson(this.archiveMarkersPath, { archiving: [], archived: [] });
    const retired = await readJson(this.retiredRestartsPath, []);
    const retiredEntries = (Array.isArray(retired) ? retired : [])
      .filter(r => r && typeof r.name === 'string' && typeof r.thread_id === 'string' && typeof r.restart_attempt === 'string')
      .map(r => [this.retireKey(r.name, r.thread_id, r.restart_attempt), r]);
    this.retiredRestarts = new Map(retiredEntries);
    this.durableRetiredRestarts = new Set(retiredEntries.map(([key]) => key));
    this.archivingThreads = new Set(markers.archiving || []);
    this.archivedThreads = new Set(markers.archived || []);
    await this.writers.load();
    this.nativeOwners.load();
    await this.archiveConfirmed.load();
    for (const m of connectors.list().filter(m => m.capabilities.versionCheck)) this.checkVersion(m.cli);
    await mkdir(path.join(this.stateDir, 'spool', 'events'));
    for (const file of await fsp.readdir(path.join(this.stateDir, 'message-start')).catch(() => [])) {
      if (!file.endsWith('.json')) continue;
      const record = await readJson(path.join(this.stateDir, 'message-start', file), null);
      if (record?.instance && record?.name) {
        this.indexMessageStart(record.name, record.instance);
        await this.withSessionLock(record.name, () => this.withHookLock(record.name, () => this.messageStartController().recover(record.instance)));
      }
    }
    await this.recoverFromTmux();
    await this.sweepPlanningCheckouts();
    await this.recoverProtectedSwitches();
    this.sweepTmp();
    this.tmpCleanupTimer = setInterval(() => this.sweepTmp(), this.tmpSweepMs);
    this.tmpCleanupTimer.unref();
    await this.screens.startup();
    await this.win.startup();
    this.winTimer = this.periodic(() => this.win.sweep(), Number(process.env.WHEELCHAIR_WIN_SWEEP_MS || 60000));
    this.winTimer.unref();
    this.screenTimer = this.periodic(() => this.screens.sweep(), Number(process.env.WHEELCHAIR_SCREEN_SWEEP_MS || 60000));
    this.screenTimer.unref();
    await mkdir(path.join(this.stateDir, 'spool', 'cards'));
    await mkdir(path.join(this.stateDir, 'spool', 'events'));
    this.recoveringCompactions = true;
    await this.prepareOfflineHooks();
    for (const s of Object.values(this.sessions)) {
      if (s?.lead_input && Object.keys(s.lead_input.pending_candidates || {}).length > 0) {
        await leadInput.refreshPendingInitializeReceipt(this, s.name, { adapters, defaultAccount }).catch(error => this.log(error));
        await this.withSessionLock(s.name, () => this.withHookLock(s.name, () => leadInput.revisitPendingCandidates(this, s))).catch(error => this.log(error));
      }
    }
    this.recoveringCompactions = false;
    await this.reconcileLostLeadPanes();
    for (const session of Object.values(this.sessions)) {
      if (session?.lead_input?.enrolled && session.status === 'stopped') {
        await leadInput.recoverArchivedResult(this, session, adapters[session.cli]).catch(error => this.log(error));
      }
    }
    await this.leadTerminal.reconcileStartup();
    await this.recoverCompactions();
    this.pollTimer = setInterval(() => this.pollReadiness().catch(error => this.log(error)), 2000);
    this.pollTimer.unref();
    this.stepsTimer = this.periodic(async () => {
      const live = this.liveTmux();
      if (live) {
        await Promise.all([this.pollSteps(live), this.pollInternalAgents(live), this.reconcileLostWorkers(live)]
          .map(task => task.catch(error => this.log(error))));
      }
    }, 2000);
    this.stepsTimer.unref();
    this.nativeTimer = this.periodic(async () => {
      const pilot = require('./lib/native/lead');
      for (const owner of this.nativeOwners.owners.values()) {
        if (owner.drained || owner.pumping || owner.retryAt > Date.now()
            || !this.nativeOwners.matches(owner, this.sessions[owner.launch.name])) continue;
        owner.pumping = pilot.pump(this, owner).then(() => {
          owner.failures = Date.now() - owner.seen < 3000 ? 0 : (owner.failures || 0) + 1;
        }).catch(error => {
          owner.failures = (owner.failures || 0) + 1;
          this.log(error);
        }).finally(() => {
          owner.retryAt = owner.failures ? Date.now() + Math.min(30000, 500 * 2 ** owner.failures) : 0;
          owner.pumping = null;
        });
      }
    }, 500);
    this.nativeTimer.unref();
    this.kimiTimer = this.periodic(() => this.pollTurns(), 1000);
    this.kimiTimer.unref();
    // Trust is the one startup screen where waiting two seconds makes a newly-created
    // worktree feel stalled. Stuck sessions and open prompts remain on pollTimer.
    this.trustTimer = this.periodic(() => this.pollTrust(), 500);
    this.trustTimer.unref();
    this.agyToolsTimer = setInterval(() => this.sweepAgyTools(), 60000);
    this.agyToolsTimer.unref();
    this.copyHashesTimer = setInterval(() => this.sweepCopyHashes(), 60000);
    this.copyHashesTimer.unref();
  }
  // The names of the running tmux sessions, or null when tmux could not be asked. "No server" is
  // a real empty answer; any other failure is unknown, and must not read as "every session ended".
  liveTmux() {
    const ls = this.tmux(['list-sessions', '-F', '#S']);
    if (ls.ok) return new Set(ls.stdout.trim().split('\n').filter(Boolean));
    if (/no server running|error connecting to .*\(No such file or directory\)/.test(ls.stderr)) return new Set();
    this.log(`tmux list-sessions failed: ${ls.stderr.trim() || `exit ${ls.status}`}`);
    return null;
  }
  isAgentLive(session, live = undefined) {
    if (!session || session.ended_at || ['ended', 'stopped', 'failed'].includes(session.status)) return false;
    if (session.transport === 'native') {
      const owner = this.nativeOwners?.owners.get(session.name);
      if (!this.nativeOwners?.matches(owner, session) || owner.stopped) return false;
      try { if (this.nativeOwners.saved(owner).process === 'stopped') return false; } catch {}
      return true;
    }
    const set = live === undefined ? this.liveTmux() : live;
    return set === null ? null : set.has(session.name);
  }
  liveNativeNames() {
    const names = new Set();
    for (const session of Object.values(this.sessions || {})) {
      if (session?.transport === 'native' && this.isAgentLive(session) === true) names.add(session.name);
    }
    return names;
  }
  async sweepTmp() {
    if (this.tmpSweeping) return;
    this.tmpSweeping = true;
    try {
      const live = this.liveTmux();
      const comparisonSources = Object.values(this.sessions).filter(s => s.comparison_build?.mode === 'comparison' && ['worker', 'verifier'].includes(s.role));
      const releasable = new Map();
      let observedExit = false;
      const exited = (s, panes) => s.transport === 'native'
        ? (s.role === 'verifier' ? this.nativeOwners.confirmedVerifierExit(s) : this.nativeOwners.confirmedWorkerExit(s))
        : panes && !panes.has(s.name);
      for (const source of comparisonSources) {
        if (!exited(source, live) || this.startingNames.has(source.name)) continue;
        if (this.archiveFenced(source.thread_id)) continue;
        if (!source.comparison_source_exit_ms && source.role === 'verifier') {
          source.comparison_source_exit_ms = Date.parse(source.stopped_at) || Date.now();
          observedExit = true;
        }
        if (!await this.comparisonSourceHeld(source)) releasable.set(source.name, source.session_instance);
      }
      if (observedExit) await this.persistSessions();
      // Native runners survive service restarts without a tmux pane. Keep
      // scratch files until exit is known, including during socket failures.
      const protectedNames = new Set(this.startingNames.keys());
      for (const [name, owner] of this.nativeOwners.owners) {
        if (!owner.stopped) protectedNames.add(name);
      }
      for (const session of Object.values(this.sessions)) {
        if (session.transport === 'native' && !this.nativeOwners.owners.has(session.name)) protectedNames.add(session.name);
      }
      this.tmpCleanup.sweep({ liveTmux: live, startingNames: protectedNames, holdManaged: (key, directory) => {
        return comparisonSources.some(source => this.tmpCleanup.sessionDirKey(source.name) === key
          && this.tmpCleanup.sessionDir(source.name) === directory && (this.sessions[source.name] !== source || this.comparison.pendingRecovery(source.thread_id) || releasable.get(source.name) !== source.session_instance));
      } });
      for (const source of comparisonSources) {
        if (source.role !== 'verifier' || !source.created_worktree || source.worktree_removed || releasable.get(source.name) !== source.session_instance) continue;
        await this.withThreadLock(source.thread_id, () => this.withSessionLock(source.name, async () => {
          const active = this.liveTmux();
          if (!exited(source, active) || this.startingNames.has(source.name) || this.sessions[source.name] !== source || await this.comparisonSourceHeld(source)) return;
          if (await this.removeVerifierCheckout(source)) { source.worktree_removed = true; await this.persistSessions(); }
        }));
      }
    }
    catch (error) { this.log(error); }
    finally { this.tmpSweeping = false; }
  }
  async comparisonSourceHeld(session) {
    if (!this.comparison?.journal || this.comparison.pendingRecovery(session.thread_id)) return true;
    const scope = { thread_id: session.thread_id, local_run_id: session.comparison_build.run_id, reporter: session.name, attempt: session.attempt_id };
    const disposition = await this.comparison.journal.sourceDisposition(scope);
    if (disposition !== 'unregistered') return disposition === 'held';
    return session.role === 'verifier' && Date.now() < session.comparison_source_exit_ms + 86_400_000;
  }
  async removeVerifierCheckout(session) {
    if (session.transport === 'native' && session.comparison_launch && !this.nativeOwners.confirmedVerifierExit(session)) return false;
    if (!session.created_worktree) return true;
    const members = session.repos ? Object.values(session.repos) : [{ path: session.worktree, worktree: session.worktree }];
    for (const member of members) {
      if (session.comparison_build?.mode === 'comparison') {
        try { await fsp.lstat(member.worktree); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      }
      const retirement = await this.win.retire(session, { kind: 'verifier', destroy: async () => {
        const removed = command('git', ['-C', member.path, 'worktree', 'remove', '--force', member.worktree]);
        return { gone: removed.ok || !fs.existsSync(member.worktree), reason: removed.stderr.trim() || 'git worktree remove failed', removed };
      } });
      if (retirement.kept || (!retirement.value.gone && session.comparison_build?.mode === 'comparison')) return false;
    }
    if (session.repos) await fsp.rmdir(session.worktree).catch(() => {});
    return true;
  }
  async retryWindowsRetirement(retire) {
    const session = this.sessions[retire.session];
    if (!session || session.status !== 'stopped' || this.archiveFenced(session.thread_id)) return;
    await this.withThreadLock(session.thread_id, () => this.withSessionLock(session.name, async () => {
      if (this.archiveFenced(session.thread_id)) return;
      if (retire.kind === 'planning') await this.removePlanningCheckout(session.name);
      else if (retire.kind === 'verifier' && session.comparison_build?.mode === 'comparison') {
        await this.win.retire(session, { kind: 'verifier', destroy: async () => ({ gone: true }) });
      } else if (retire.kind === 'verifier' && await this.removeVerifierCheckout(session)) {
        session.worktree_removed = true;
        await this.persistSessions();
      }
    }));
  }
  async retireVerifierCheckout(session) {
    // A confirmed Archive records the verifier checkout's custody first and removes it safely.
    if (this.archiveFenced(session.thread_id)) return;
    if (session.comparison_build?.mode === 'comparison') setImmediate(() => this.sweepTmp());
    else await this.removeVerifierCheckout(session);
  }
  sweepAgyTools() {
    if (!this.stateDir) return;
    const specs = [
      { dir: path.join(this.stateDir, 'agy-tools'), name: entry => decodeURIComponent(entry), legacy: true },
      { dir: path.join(this.stateDir, 'settings'), name: entry => entry.endsWith('.mcp.json') ? entry.slice(0, -'.mcp.json'.length) : null },
      { dir: path.join(this.stateDir, 'win-ready'), name: entry => entry },
    ];
    const scans = specs.map(spec => {
      let entries;
      try { entries = fs.readdirSync(spec.dir); } catch (error) { if (error.code !== 'ENOENT') this.log(error); return { ...spec, decoded: [] }; }
      const decoded = entries.map(entry => {
        let name;
        try { name = spec.name(entry); safeName(name, 'session name'); if (!name.startsWith('wc-')) name = null; } catch { name = null; }
        return { entry, name };
      }).filter(item => spec.legacy || item.name);
      return { ...spec, decoded };
    });
    if (!scans.some(scan => scan.decoded.length)) return;
    const starting = new Set(this.startingNames.keys());
    const live = this.liveTmux();
    if (!live) return;
    for (const { dir, decoded } of scans) {
    const groups = new Map();
    for (const item of decoded) {
      if (!item.name) continue;
      const tmuxName = item.name.replace(/[.:]/g, '_');
      if (!groups.has(tmuxName)) groups.set(tmuxName, []);
      groups.get(tmuxName).push(item);
    }
    const protectedEntries = new Set();
    const mtime = item => {
      if (!('mtime' in item)) {
        try { item.mtime = fs.lstatSync(path.join(dir, item.entry)).mtimeMs; }
        catch (error) { this.log(error); item.mtime = null; }
      }
      return item.mtime;
    };
    const byName = (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0;
    // tmux rewrites `.` and `:` to `_`, so several dirs can map to one live name.
    // The machine's record identifies the running session; a refused start has no record.
    for (const [tmuxName, group] of groups) {
      if (!live.has(tmuxName)) continue;
      const recorded = group.filter(item => this.sessions[item.name] && this.sessions[item.name].status !== 'stopped');
      let chosen;
      if (recorded.length) {
        recorded.sort((a, b) => (Date.parse(this.sessions[b.name].created_at) - Date.parse(this.sessions[a.name].created_at)) ||
          Number(b.name === tmuxName) - Number(a.name === tmuxName) || byName(a, b));
        chosen = recorded[0];
      } else {
        chosen = group.find(item => item.name === tmuxName);
        if (!chosen) {
          const readable = group.filter(item => mtime(item) !== null);
          readable.sort((a, b) => mtime(b) - mtime(a) || byName(a, b));
          chosen = readable[0];
        }
      }
      if (chosen) protectedEntries.add(chosen);
    }
    for (const item of decoded) {
      if (protectedEntries.has(item) || (item.name && starting.has(item.name))) continue;
      const age = mtime(item);
      if (age === null || Date.now() - age < 60000) continue;
      try { fs.rmSync(path.join(dir, item.entry), { recursive: true, force: true }); }
      catch (error) { this.log(error); }
    }
    }
  }
  // Spec "Machine service on the hub": a live wc-* tmux session missing from sessions.json (a lost or
  // stale file) is adopted again, so it can still be read, typed into and stopped.  It has no token.
  async recoverFromTmux() {
    let changed = false;
    const live = this.liveTmux();
    for (const session of Object.values(this.sessions)) {
      if (session.comparison_launch === 'starting' && this.comparisonLaunchState(session, live) === 'started') {
        this.confirmComparisonLaunch(session);
        changed = true;
      }
    }
    for (const name of live || []) {
      if (!name.startsWith('wc-') || name.startsWith('wc-login-') || this.sessions[name] || this.nativeOwners?.reserved(name)) continue;
      const parsed = /^wc-(.+?)-(sub-lead|lead|worker|reviewer|verifier|[a-z]+)(?:-\d+)?$/.exec(name);
      if (!parsed) continue;
      // An unrecorded drafting pane has no token and cannot report: end it so its start can be repeated.
      if (this.stateDir && planning.hasRecord(this.stateDir, name)) { this.tmux(['kill-session', '-t', `=${name}`]); continue; }
      const pane = this.tmux(['capture-pane', '-p', '-t', name]);
      const where = this.tmux(['display-message', '-p', '-t', name, '#{pane_current_path}']);
      const recovered = connectors.list().filter(m => m.capabilities.recover).sort((a, b) => a.recoverRank - b.recoverRank).find(m => pane.ok && adapters[m.cli].recognizePane(pane.stdout)) || connectors.list().find(m => m.recoverFallback);
      this.sessions[name] = { name, thread_id: parsed[1], role: parsed[2], status: 'ready', recovered: true,
        cli: recovered.cli, pane_generation: 1, session_instance: crypto.randomUUID(),
        worktree: where.ok ? where.stdout.trim() : '', created_worktree: false, token: '', created_at: new Date().toISOString() };
      if (recovered.capabilities.restartLoss) this.sessions[name].end_reason = adapters[recovered.cli].restartLossReason();
      changed = true;
    }
    if (changed) await this.persistSessions();
    for (const session of Object.values(this.sessions)) if (connectors.manifest(session.cli)?.stopWhenEnded && session.end_reason && session.status !== 'stopped') await this.stopFatal(session);
  }
  async withSessionLock(name, fn) {
    this.submitQueues ||= new Map();
    const prev = this.submitQueues.get(name) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.submitQueues.set(name, next);
    try { return await next; } finally { if (this.submitQueues.get(name) === next) this.submitQueues.delete(name); }
  }
  async withHookLock(name, fn) {
    this.hookLocks ||= new Map();
    const prev = this.hookLocks.get(name);
    let release;
    const current = new Promise(resolve => { release = resolve; });
    this.hookLocks.set(name, current);
    if (prev) await prev;
    try { return await fn(); } finally {
      release();
      if (this.hookLocks.get(name) === current) this.hookLocks.delete(name);
    }
  }
  async getManagedTurnKey() {
    if (this.managedTurnKey) return this.managedTurnKey;
    if (this.managedTurnKeyPromise) return this.managedTurnKeyPromise;
    this.managedTurnKeyPromise = (async () => {
      if (!this.stateDir) {
        this.managedTurnKey = crypto.randomBytes(32).toString('hex');
        return this.managedTurnKey;
      }
      const keyPath = path.join(this.stateDir, 'managed-turn.key');
      try {
        const existing = (await fsp.readFile(keyPath, 'utf8')).trim();
        if (existing) { this.managedTurnKey = existing; return existing; }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const created = crypto.randomBytes(32).toString('hex');
      await mkdir(this.stateDir);
      await atomicWrite(keyPath, `${created}\n`, 0o600);
      this.managedTurnKey = created;
      return created;
    })();
    try {
      return await this.managedTurnKeyPromise;
    } finally {
      this.managedTurnKeyPromise = null;
    }
  }
  async persistSessions() {
    // Independent sessions share one file. A delayed older rename must not
    // replace a newer protected switch outcome or submission receipt.
    const previous = this.sessionWrite || Promise.resolve();
    const write = previous.catch(() => {}).then(() => atomicWrite(
      this.sessionsPath,
      `${JSON.stringify(this.sessions, (key, value) => key === 'transcript_unsaved' ? undefined : value)}\n`,
    ));
    this.sessionWrite = write;
    try {
      await write;
    } finally {
      if (this.sessionWrite === write) delete this.sessionWrite;
    }
  }
  log(error) { process.stderr.write(`machine: ${error.message || error}\n`); }
  async secret() {
    if (!this.config.secret_file) return '';
    return (await fsp.readFile(this.config.secret_file, 'utf8')).trim();
  }
  async authorize(request, kind, sessionName) {
    if (kind === 'hub') {
      const expected = await this.secret();
      if (!expected || request.headers[HUB_HEADER] !== expected) throw Object.assign(new Error('machine secret required'), { status: 401 });
      return null;
    }
    const token = request.headers[TOKEN_HEADER] || (request.headers.authorization || '').replace(/^Bearer\s+/i, '');
    let startingBuild;
    const found = Object.values(this.sessions).find(session => {
      if (!session.token) return false; // a recovered session has no token and must not match an empty one
      const got = Buffer.from(token || ''); const expected = Buffer.from(session.token || '');
      if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return false;
      if (session.transport === 'native' && session.comparison_launch) {
        if (session.comparison_launch === 'starting') startingBuild = session;
        if (session.status !== 'ready' || !this.nativeOwners.matches(this.nativeOwners.owners.get(session.name), session)) return false;
      }
      return this.hasManagedLaunch(session);
    });
    // A provider may emit its first tool immediately after accepting the role.
    // Join only this launch, then require the same current, admitted identity.
    if (!found && startingBuild && (!sessionName || sessionName === startingBuild.name)) {
      const pending = this.startingNames.get(startingBuild.name);
      if (pending) await pending.catch(() => {});
      else await require('./lib/native/build').recoverRole(this, startingBuild);
      if (this.sessions[startingBuild.name] === startingBuild && startingBuild.status === 'ready'
          && startingBuild.comparison_launch === 'started'
          && this.nativeOwners.matches(this.nativeOwners.owners.get(startingBuild.name), startingBuild)) return startingBuild;
    }
    if (!found || (sessionName && found.name !== sessionName)) throw Object.assign(new Error('session token required'), { status: 401 });
    return found;
  }
  tmux(args, { person = false, ...options } = {}) {
    const input = args[0] === 'send-keys' || args[0] === 'paste-buffer';
    const target = input ? args.indexOf('-t') : -1;
    const name = target < 0 ? null : String(args[target + 1]).replace(/^=/, '').replace(/:.*$/, '');
    const session = name && (this.sessions[name] || this.startingMeta?.get(name));
    if (session?.transport === 'native' || (name && this.nativeOwners?.reserved(name))) {
      return { ok: false, status: 409, stdout: '', stderr: 'native session has no terminal' };
    }
    // The confirmed fence and the terminal write are both synchronous. Detached
    // login panes have no managed thread and keep their own input path.
    if (session && this.archiveFenced(session.thread_id)) {
      return { ok: false, status: 409, stdout: '', stderr: 'thread is archiving' };
    }
    const current = input && this.sessions[name];
    const generation = current?.pane_generation;
    const isCurrent = () => this.sessions[name] === current && current.pane_generation === generation
      && current.status === 'ready' && !current.end_reason;
    const readPane = () => {
      try { return this.pane(name, false, 0, args[target + 1]); } catch { return null; }
    };
    if (current && isCurrent() && !person) this.activity?.beforeWrite?.(current, readPane);
    const result = command('tmux', args, options);
    if (current && result.ok) {
      const now = Date.now();
      this.activity?.input(name, now);
      if (isCurrent()) this.activity?.wrote?.(current, { person, readPane, isCurrent }, now);
      if (args[0] === 'send-keys' && ['Enter', 'C-m'].includes(args.at(-1)) && current.idle_backstop) current.idle_backstop.submitted_since = true;
    }
    return result;
  }
  managed(name) {
    const session = this.sessions[name];
    if (!session || !name.startsWith('wc-')) throw Object.assign(new Error('unknown managed session'), { status: 404 });
    if (!this.hasManagedLaunch(session)) {
      throw Object.assign(new Error('comparison launch is unsettled'), { status: 409 });
    }
    return session;
  }
  // `color` keeps the escape codes (capture-pane -e) for the terminal page; the internal
  // checks that match pane text read it plain.
  pane(name, color = false, history = 0, target = `=${name}:`) {
    const session = this.managed(name);
    const result = this.tmux(['capture-pane', '-p', ...(connectors.manifest(session.cli)?.joinPaneLines ? ['-J'] : []), ...(color ? ['-e'] : []), ...(history > 0 ? ['-S', `-${history}`] : []), '-t', target]);
    if (!result.ok) throw Object.assign(new Error(result.stderr.trim() || 'tmux pane unavailable'), { status: 409 });
    return scrubOutput(result.stdout);
  }
  sessionName(threadId, role) {
    safeName(threadId, 'thread id'); safeName(role, 'role');
    const base = `wc-${threadId}-${role}`;
    let n = 1; let candidate = base;
    while (this.sessions[candidate]) candidate = `${base}-${++n}`;
    return candidate;
  }
  checkoutKey(directory) {
    try { return fs.realpathSync(directory); } catch { return path.resolve(directory); }
  }
  // A replacement worker reuses a dead worker's worktree. It must be alone there: the hub's record
  // of who is dead can be wrong or missing (a queued start, a lost response), so this service, which
  // sees every session, has the final say. Each transport must prove the prior worker exited.
  refuseSharedWorktree(worktree, sessionName) {
    // A failed terminal kill may also record the session as stopped.
    const others = Object.values(this.sessions).filter(other => other.role === 'worker' && other.name !== sessionName
      && other.transport !== 'native' && other.worktree && this.checkoutKey(other.worktree) === worktree);
    const conflict = (this.startingWorktrees.has(worktree) && 'another start') || this.nativeOwners?.workerConflict(worktree) || (() => {
      if (!others.length) return null;
      const live = this.liveTmux();
      if (!live) return 'tmux could not be checked';
      return others.find(other => live.has(other.name))?.name || null;
    })();
    if (conflict) throw Object.assign(new Error(`worker worktree is in use (${conflict}): ${worktree}`), { status: 409 });
    this.startingWorktrees.add(worktree); // released by start() once this session is recorded or failed
  }
  projectLead() { return projectLead({ stateDir: this.stateDir, commandAsync, inRepoQueue: this.inRepoQueue.bind(this) }); }
  async createPlanningWorktree(input, name) {
    if (!await this.removePlanningCheckout(name)) die('an earlier planning checkout could not be removed');
    const thread = threadName(input.thread_id);
    const repo = input.multi_repo ? null : path.resolve(input.project_dir);
    const root = input.multi_repo
      ? path.join(this.stateDir, 'workspaces', `${thread}-${name}`)
      : path.join(this.stateDir, 'worktrees', safeName(input.project || path.basename(repo), 'project'), name);
    if (await fsp.lstat(root).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; })) die(`the planning checkout folder ${root} is already in use`);
    const members = input.multi_repo
      ? input.multi_repo.repos.map(member => ({ repo: path.resolve(member.path), worktree: path.join(root, member.alias) }))
      : [{ repo, worktree: root }];
    await planning.writeRecord(this.stateDir, { name, thread_id: thread, attempt_id: input.attempt_id, root, members });
    if (input.multi_repo) return { ...await this.createMultiWorktree(input, name), branch: null };
    return this.inRepoQueue(repo, async () => {
      const added = await commandAsync('git', ['-C', repo, 'worktree', 'add', '--detach', root, input.input_commit]);
      if (!added.ok) die(added.stderr.trim() || 'git worktree add failed');
      await linkInstalledPackages(repo, root);
      const repositoryDefault = await this.defaultBranch(repo);
      return { worktree: root, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch: null };
    });
  }
  async removePlanningCheckout(name) {
    if (this.nativeOwners?.reserved(name)) {
      const owner = this.nativeOwners.owners.get(name);
      if (!owner?.planningAttempt || (await this.nativeOwners.inspect(owner.launch)).process !== 'stopped') return false;
    }
    return planning.removeCheckout(this.stateDir, name, { run: commandAsync, inRepoQueue: this.inRepoQueue.bind(this), retire: async (record, destroy) => {
      const session = this.sessions[name] || { name, thread_id: record.thread_id, worktree: record.root, repos: record.members.length > 1 ? {} : undefined };
      return this.win.retire(session, { kind: 'planning', destroy });
    } });
  }
  async sweepPlanningCheckouts() {
    for (const record of await planning.listRecords(this.stateDir)) {
      const session = this.sessions[record.name];
      if (session ? session.status !== 'stopped' : !this.isRetiredStart(record.name, record.thread_id, record.attempt_id)) continue;
      await this.removePlanningCheckout(record.name).catch(error => this.log(error));
    }
  }
  // Retires one planning attempt for good, then reports whether it has fully ended.
  async cancelPlanning(name, threadId, attemptId) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    threadName(threadId);
    if (typeof attemptId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(attemptId)) die('attempt_id required');
    const record = await planning.readRecord(this.stateDir, name);
    const other = item => item.thread_id !== threadId || item.attempt_id !== attemptId;
    const current = this.sessions[name], starting = this.startingMeta.get(name);
    if ([current, starting].some(item => item && (!planning.isPlanning(item) || other(item))) || (record && other(record))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
    const native = this.nativeOwners.reserved(name) || current?.transport === 'native';
    const owner = this.nativeOwners.owners.get(name);
    if (native && (!owner || owner.thread !== threadId || owner.planningAttempt !== attemptId
        || (current && !this.nativeOwners.matches(owner, current)))) return { pending: true, state: 'unknown' };
    const key = this.retireKey(name, threadId, attemptId);
    if (!this.retiredRestarts.has(key)) this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: attemptId, retired_at: new Date().toISOString() });
    await this.ensureRetiredPersisted(key);
    const pending = state => ({ pending: true, state });
    if (native) {
      if (!await this.nativeOwners.stop(owner.launch)) return pending('running');
      if (this.startingNames.has(name)) return pending('starting');
      if (current && (await this.stop(name))?.pending) return pending('running');
      if (!await this.removePlanningCheckout(name)) return pending('cleanup');
      return { ok: true, state: 'retired' };
    }
    this.tmux(['kill-session', '-t', `=${name}`]);
    // A start in progress sees the retirement and removes what it made.
    if (this.startingNames.has(name)) return pending('starting');
    const live = this.liveTmux();
    if (!live) return pending('unknown');
    if (live.has(name)) return pending('running');
    if (this.sessions[name] && (await this.stop(name))?.pending) return pending('running');
    if (!await this.removePlanningCheckout(name)) return pending('cleanup');
    return { ok: true, state: 'retired' };
  }
  async createWorktree(input, sessionName, existingOnly = false) {
    if (planning.isPlanning(input)) return this.createPlanningWorktree(input, sessionName);
    if (input.project_lead_helper === true) {
      const id = threadName(input.thread_id);
      const borrowed = input.multi_repo
        ? await this.projectLead().runMulti(input.multi_repo, id, false)
        : await this.projectLead().run(input.project_dir, id, false);
      return { worktree: borrowed.worktree, branch: null, defaultBranch: null, created_worktree: false };
    }
    if (input.multi_repo && input.project_lead !== true) return this.createMultiWorktree(input, sessionName, existingOnly);
    if (input.project_lead === true) return input.multi_repo ? this.projectLead().runMulti(input.multi_repo, threadName(input.thread_id), true) : this.projectLead().run(input.project_dir, threadName(input.thread_id), true);
    if (input.assistant === true) {
      const worktree = path.join(this.stateDir, 'assistant');
      if (Object.hasOwn(input, 'worktree') && (typeof input.worktree !== 'string' || path.resolve(input.worktree) !== worktree)) die('invalid start body');
      await fsp.mkdir(worktree, { recursive: true });
      return { worktree, defaultBranch: null, branch: null };
    }
    if (input.worktree) {
      const worktree = path.resolve(input.worktree);
      if (input.role === 'worker' && input.branch) {
        let stat;
        try { stat = await fsp.stat(worktree); } catch { die(`worker worktree does not exist: ${worktree}`); }
        if (!stat.isDirectory()) die(`worker worktree is not a directory: ${worktree}`);
        const current = await commandAsync('git', ['-C', worktree, 'rev-parse', '--abbrev-ref', 'HEAD']);
        if (!current.ok || current.stdout.trim() !== input.branch) die(`worker worktree is not on branch ${input.branch}`);
      }
      const origin = await commandAsync('git', ['-C', worktree, 'remote', 'get-url', 'origin']);
      const repositoryDefault = origin.ok ? await this.defaultBranch(worktree) : null;
      return { worktree, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch: input.branch || null };
    }
    const repo = input.project_dir || input.projectDir || input.repo;
    if (!repo) die('worktree or project_dir required');
    const project = safeName(input.project || path.basename(repo), 'project');
    const thread = safeName(input.thread_id || input.threadId, 'thread id');
    let branch = input.branch || idOnly(thread);
    if (input.role === 'worker') {
      // Starts overlap while git runs, so the count alone can land on a branch already in use
      // (an earlier start failed, a later one took the next number). Skip any branch a recorded
      // worker holds or a start in progress has named.
      const workers = Object.values(this.sessions).filter(s => s.thread_id === thread && s.role === 'worker');
      const taken = new Set([...workers.map(s => s.branch), ...this.startingBranches]);
      let n = workers.length + 1;
      while (taken.has(`wc-${thread}-w${n}`)) n += 1;
      branch = `wc-${thread}-w${n}`;
    }
    safeName(branch, 'branch');
    if (input.role === 'worker') this.startingBranches.add(branch); // released by startNamed
    // A verifier checks out the thread's branch detached, so it needs a directory of its own
    // rather than the branch's, which the lead's worktree already holds.
    const destination = input.role === 'verifier'
      ? path.join(this.stateDir, 'worktrees', project, safeName(sessionName, 'session name'))
      : path.join(this.stateDir, 'worktrees', project, identity(branch, thread));
    // Two fetches into one repo at once can fail on ref locks, so starts in the same repo take
    // turns here; starts in other repos, and every other request, carry on meanwhile.
    const queued = this.inRepoQueue(path.resolve(repo), async () => {
      if (input.from_remote_branch !== undefined) {
        const sha = input.from_remote_branch?.sha;
        if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha) || !matches(branch, thread)) die('invalid remote branch checkout');
        const remote = await this.fetchHandoffBranch(repo, branch);
        const ancestor = async (a, b) => (await commandAsync('git', ['-C', repo, 'merge-base', '--is-ancestor', a, b])).ok;
        if (!remote.remote_has_branch || !await ancestor(sha, remote.remote_tip)) die('requested commit is not on the remote branch');
        const run = async (...args) => {
          const result = await commandAsync('git', ['-C', repo, ...args]);
          if (!result.ok) die(result.stderr.trim() || 'git command failed');
          return result.stdout.trim();
        };
        const exists = await fsp.lstat(destination).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
        let createdBranch = false;
        if (exists) {
          const symbolic = await commandAsync('git', ['-C', destination, 'symbolic-ref', '--quiet', '--short', 'HEAD']);
          const current = await commandAsync('git', ['-C', destination, 'rev-parse', '--verify', 'HEAD']);
          const top = await commandAsync('git', ['-C', destination, 'rev-parse', '--show-toplevel']);
          const worktrees = await run('worktree', 'list', '--porcelain');
          const registered = worktrees.split('\n').includes(`worktree ${path.resolve(destination)}`);
          if (!registered || !symbolic.ok || symbolic.stdout.trim() !== branch || !current.ok || !top.ok || path.resolve(top.stdout.trim()) !== path.resolve(destination) || !await ancestor(current.stdout.trim(), sha)) die(`the checkout folder for ${branch} is in an unexpected state`);
          await run('-C', destination, 'merge', '--ff-only', sha);
        } else {
          const local = await commandAsync('git', ['-C', repo, 'rev-parse', '--verify', `refs/heads/${branch}`]);
          if (!local.ok) { await run('worktree', 'add', '-b', branch, destination, sha); createdBranch = true; }
          else if (await ancestor(local.stdout.trim(), sha)) {
            await run('worktree', 'add', destination, branch);
            await run('-C', destination, 'merge', '--ff-only', sha);
          } else die(`a local branch ${branch} already exists and differs`);
        }
        await run('-C', destination, 'config', `branch.${branch}.remote`, 'origin');
        await run('-C', destination, 'config', `branch.${branch}.merge`, `refs/heads/${branch}`);
        await linkInstalledPackages(repo, destination);
        const repositoryDefault = await this.checkoutDefault(input.role, repo);
        return { worktree: destination, defaultBranch: sentBase(input) || repositoryDefault, repository_default: repositoryDefault, branch, created_branch: createdBranch };
      }
      const sent = sentBase(input);
      const pinned = input.role === 'verifier' && input.comparison_report?.revision;
      if (sent && !input.base && !(input.role === 'verifier' && (pinned || input.verify_ref))) await this.requireBase(repo, sent);
      const fetch = await commandAsync('git', ['-C', repo, 'fetch', 'origin']);
      if (!fetch.ok) die(fetch.stderr.trim() || 'git fetch failed');
      const repositoryDefault = await this.checkoutDefault(input.role, repo);
      const defaultBranch = sent || repositoryDefault;
      const base = input.base || `origin/${defaultBranch}`;
      const args = input.role === 'verifier'
        ? ['-C', repo, 'worktree', 'add', '--detach', destination, pinned || input.verify_ref || base]
        // --no-track: a branch made from origin/main would otherwise track main, and a plain
        // push of the thread's branch is then refused.
        : ['-C', repo, 'worktree', 'add', '--no-track', '-b', branch, destination, base];
      const added = await commandAsync('git', args);
      if (!added.ok) die(added.stderr.trim() || 'git worktree add failed');
      await linkInstalledPackages(repo, destination);
      return { worktree: destination, defaultBranch, repository_default: repositoryDefault, branch, created_branch: input.role !== 'verifier' };
    });
    // A failed start never reaches startNamed's release, so it lets its branch name go here.
    return queued.catch((error) => { if (input.role === 'worker') this.startingBranches.delete(branch); throw error; });
  }
  async createMultiWorktree(input, name, existingOnly = false) {
    const spec = input.multi_repo;
    const validated = await multiRepo.validate(spec, commandAsync);
    if (!multiRepo.validAlias(spec.primary) || !validated.repos.some(r => r.alias === spec.primary)) die('invalid primary repository');
    const pinned = input.role === 'verifier' && input.comparison_report?.revision;
    if (pinned && (validated.repos.length !== Object.keys(pinned).length || validated.repos.some(repo => !Object.hasOwn(pinned, repo.alias)))) die('comparison revision has wrong repository aliases');
    const thread = threadName(input.thread_id);
    let branch = input.branch || idOnly(thread);
    if (input.role === 'worker' && !input.worktree) {
      const taken = new Set([...Object.values(this.sessions).filter(s => s.thread_id === thread && s.role === 'worker').map(s => s.branch), ...this.startingBranches]);
      let n = 1; while (taken.has(`wc-${thread}-w${n}`)) n++;
      branch = `wc-${thread}-w${n}`;
      this.startingBranches.add(branch);
    }
    safeName(branch, 'branch');
    const drafting = planning.isPlanning(input);
    const detached = input.role === 'verifier' || drafting;
    const worktree = input.worktree ? path.resolve(input.worktree) : path.join(this.stateDir, 'workspaces', input.role === 'worker' ? `${thread}-${branch.match(/w[0-9]+$/)?.[0]}` : detached ? `${thread}-${name}` : thread);
    const transaction = { worktree, made: [], branches: [], branch, repos: Object.create(null) };
    // The caller owns rollback even if creation fails partway through.
    input._multiTransaction = transaction;
    if (!existingOnly) await fsp.mkdir(worktree, { recursive: true });
    for (const repo of validated.repos) {
      const target = path.join(worktree, repo.alias);
      await this.inRepoQueue(repo.path, async () => {
        const run = async (...args) => { const r = await commandAsync('git', ['-C', repo.path, ...args]); if (!r.ok) die(r.stderr.trim() || 'git command failed'); return r.stdout.trim(); };
        const exists = await fsp.stat(target).then(s => s.isDirectory(), error => { if (error.code === 'ENOENT') return false; throw error; });
        const sent = sentBase(repo);
        let repositoryDefault = exists ? await this.defaultBranch(repo.path) : null;
        if (exists) {
          const top = await run('-C', target, 'rev-parse', '--show-toplevel');
          const common = await run('-C', target, 'rev-parse', '--git-common-dir');
          if (await fsp.realpath(top) !== await fsp.realpath(target) || await fsp.realpath(path.resolve(target, common)) !== repo.common_dir) die('unexpected workspace checkout');
          if (!detached && await run('-C', target, 'branch', '--show-current') !== branch) die('unexpected workspace branch');
          if (pinned && (await run('-C', target, 'branch', '--show-current') || await run('-C', target, 'rev-parse', 'HEAD') !== pinned[repo.alias])) die('unexpected comparison verification checkout');
        } else {
          if (existingOnly || (input.restart_attempt && input.required_native_protocol === 1))
            throw Object.assign(Error(existingOnly ? 'saved native checkout missing' : 'native restart checkout missing'), { status: 409 });
          const local = detached ? null : await commandAsync('git', ['-C', repo.path, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
          if (sent && local && !local.ok && input.role !== 'worker' && !input.base) await this.requireBase(repo.path, sent, repo.alias);
          // A planning snapshot names commits this clone already holds, so it needs no fetch.
          const fetch = drafting ? { ok: true } : await commandAsync('git', ['-C', repo.path, 'fetch', 'origin']);
          if (!fetch.ok) die(fetch.stderr.trim() || 'git fetch failed');
          repositoryDefault = await this.checkoutDefault(input.role, repo.path);
          if (detached) await run('worktree', 'add', '--detach', target, drafting ? input.input_members[repo.alias] : pinned?.[repo.alias] || input.verify_ref || idOnly(thread));
          else {
            if (local.ok) await run('worktree', 'add', target, branch);
            else {
              await run('worktree', 'add', '--no-track', '-b', branch, target, input.role === 'worker' ? (input.base || idOnly(thread)) : (input.base || `origin/${sent || repositoryDefault}`));
              transaction.branches.push({ path: repo.path, branch });
            }
          }
          transaction.made.push({ path: repo.path, worktree: target });
          await linkInstalledPackages(repo.path, target);
        }
        transaction.repos[repo.alias] = { path: repo.path, worktree: target, branch: detached ? null : branch, default_branch: sent || repositoryDefault, repository_default: repositoryDefault, origin_slug: repo.origin_slug };
      });
    }
    return { ...transaction, primary_worktree: transaction.repos[spec.primary].worktree, defaultBranch: transaction.repos[spec.primary].default_branch, repository_default: transaction.repos[spec.primary].repository_default };
  }
  async rollbackMulti(transaction) {
    if (!transaction) return;
    for (const member of transaction.made.reverse()) await this.inRepoQueue(member.path, async () => { await commandAsync('git', ['-C', member.path, 'worktree', 'remove', '--force', member.worktree]); });
    for (const ref of transaction.branches.reverse()) await this.inRepoQueue(ref.path, async () => { await commandAsync('git', ['-C', ref.path, 'branch', '-D', ref.branch]); });
    await fsp.rmdir(transaction.worktree).catch(() => {});
  }
  // Fetches a base by name and says why it cannot be used. Call from inside the repository's queue.
  async baseProblem(repo, base, alias) {
    const found = await branches.fetchBase(repo, base);
    if (found.ok) return null;
    return { code: found.code, message: found.code === 'base_missing' ? branches.missingMessage(base, alias) : `${alias ? `${alias}: ` : ''}${found.message}` };
  }
  async requireBase(repo, base, alias) {
    const problem = await this.baseProblem(repo, base, alias);
    if (problem) throw Object.assign(new Error(problem.message), { status: 422, code: problem.code, branch: base, ...(alias ? { alias } : {}) });
  }
  async inRepoQueue(repo, work) {
    const previous = this.repoQueues.get(repo) || Promise.resolve();
    const run = previous.then(work, work);
    const tail = run.catch(() => {});
    this.repoQueues.set(repo, tail);
    try { return await run; } finally { if (this.repoQueues.get(repo) === tail) this.repoQueues.delete(repo); }
  }
  // The one answer to "which repository default does a thread start from": GitHub's present one, from
  // the listing the picker uses. The clone's origin/HEAD is written only when the clone is made.
  async startDefault(repo) {
    try { return (await branches.list(repo)).default; } catch { return this.defaultBranch(repo); }
  }
  // Only a lead start decides a thread's base; every other start reads the clone, with no network call.
  checkoutDefault(role, repo) { return role === 'lead' ? this.startDefault(repo) : this.defaultBranch(repo); }
  async defaultBranch(repo) {
    const symbolic = await commandAsync('git', ['-C', repo, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    const remote = symbolic.stdout.trim();
    if (symbolic.ok && remote.startsWith('origin/') && remote.length > 'origin/'.length) return remote.slice('origin/'.length);
    const shown = await commandAsync('git', ['-C', repo, 'remote', 'show', 'origin']);
    const match = shown.stdout.match(/^\s*HEAD branch:\s*(\S+)\s*$/m);
    return match ? match[1] : 'main';
  }
  commandFor(input, session, worktree, promptPath, rolePrompt, mcp, context = {}) {
    const adapter = adapters[input.cli];
    if (!adapter) die(`cli must be ${listWords(connectors.list().map(m => m.cli))}`);
    return adapter.command(input, session, worktree, { ...(context.launchExtras || {}), stateDir: this.stateDir, promptPath, rolePrompt, mcp, tools: TOOL_ROLES.has(input.role), accountDir: session.account_dir, wsl: context.wsl, mount: context.mount, replaceEntries: context.replaceEntries, engines: context.engines, extraServers: context.extraServers, resume: context.resume });
  }

  threadWorktree(input, worktree) {
    try {
      const workspace = path.join(this.stateDir, 'workspaces', safeName(input.thread_id, 'thread id'));
      if (input.multi_repo && [workspace, input.primary_worktree].filter(Boolean).some(p => fs.realpathSync(worktree) === fs.realpathSync(p))) return true;
      const repo = input.project_dir || input.projectDir || input.repo;
      const project = safeName(input.project || (repo && path.basename(repo)), 'project');
      const thread = safeName(input.thread_id, 'thread id');
      return fs.realpathSync(worktree) === fs.realpathSync(path.join(this.stateDir, 'worktrees', project, 'wc', thread));
    } catch { return false; }
  }
  async tmuxPath() { return process.env.PATH || ''; }
  validProjectToolsState(value) {
    const plain = v => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
    const lines = v => Array.isArray(v) && v.every(line => plain(line) && Array.isArray(line.names) && line.names.every(name => typeof name === 'string') && typeof line.text === 'string');
    return plain(value) && Number.isSafeInteger(value.seq) && value.seq >= 0 && lines(value.file) && (value.folder === undefined || lines(value.folder)) && lines(value.programs) && (value.keyed === undefined || (plain(value.keyed) && Object.values(value.keyed).every(lines))) && plain(value.clis) && Object.values(value.clis).every(cli => plain(cli) && lines(cli.lines) && typeof cli.thread === 'boolean' && (typeof cli.hash === 'string' || cli.hash === null));
  }
  updateProjectTools(input, session, worktree, promptPath, rolePrompt, read, built, thread, programs, folder = [], extraServers = [], keyed = []) {
    // Machines built without the constructor (some tests) get the maps on first use.
    this.projectToolsBoot ||= crypto.randomUUID(); this.projectToolsState ||= new Map(); this.projectToolsWrites ||= new Map();
    const id = encodeURIComponent(safeName(input.thread_id, 'thread id'));
    let state = this.projectToolsState.get(id);
    if (!state) {
      try { state = JSON.parse(fs.readFileSync(path.join(this.stateDir, 'project-tools', `${id}.json`), 'utf8')); }
      catch { state = null; }
      if (!this.validProjectToolsState(state)) state = { seq: 0, file: [], programs: [], clis: {} };
      this.projectToolsState.set(id, state);
    }
    const { mcp, warnings, hash } = read;
    state.keyed ||= {};
    for (const name of Object.keys(state.keyed)) { const other = this.sessions?.[name]; if (name !== session.name && (!other || other.ended_at || ['ended', 'stopped', 'failed'].includes(other.status))) delete state.keyed[name]; }
    state.keyed[session.name] = keyed;
    if (thread) state.folder = folder;
    if (mcp === null && warnings.length && !extraServers.length) {
      if (thread) state.file = warnings;
    } else if ((mcp === null || mcp.names.length === 0) && !extraServers.length) {
      if (thread) { state.file = []; state.programs = []; state.clis = {}; }
    } else {
      state.clis[input.cli] = { hash, thread, lines: built.warnings || [] };
      if (thread) { state.file = warnings; state.programs = programs; }
      for (const [cli, prior] of Object.entries(state.clis)) {
        if (cli === input.cli || !prior.lines.length || !(prior.hash === hash || (thread && prior.thread))) continue;
        const other = adapters[cli];
        if (!other) continue;
        const result = other.command({ ...input, cli, role: 'worker' }, { ...session }, worktree, { stateDir: this.stateDir, promptPath, rolePrompt, mcp, tools: true, extraServers });
        state.clis[cli] = { hash, thread, lines: result.warnings || [] };
      }
    }
    state.seq += 1;
    const previous = this.projectToolsWrites.get(id) || Promise.resolve();
    const write = previous.then(async () => {
      const file = path.join(this.stateDir, 'project-tools', `${id}.json`), temp = `${file}.tmp`;
      try { await mkdir(path.dirname(file)); await fsp.writeFile(temp, `${json(this.projectToolsState.get(id))}\n`, { mode: 0o600 }); await fsp.rename(temp, file); }
      catch (error) { await fsp.unlink(temp).catch(() => {}); this.log(error); }
    });
    this.projectToolsWrites.set(id, write);
    session.project_tools = JSON.parse(json({ boot: this.projectToolsBoot, ...state, ...(session.repos ? { folder } : {}) }));
  }

  // Only authenticated hub requests can supply these bindings. Keep their data private.
  comparisonInput(input) {
    const guarded = ['expected_version', 'comparison_build', 'comparison_report', 'dispatch_attempt_id', 'recovery_replaces'].some(key => Object.hasOwn(input, key));
    if (!guarded) return null;
    const id = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
    const build = input.comparison_build;
    if (!COMPARISON_ROLES.has(input.role) || input.purpose !== undefined || input.prompt_role !== undefined
      || input.assistant || input.project_lead || input.package_coordinator || input.restart_attempt || input.idle_start
      || typeof input.name !== 'string' || !/^wc-[A-Za-z0-9_-]+$/.test(input.name)
      || typeof input.token !== 'string' || !input.token || !id(input.attempt_id)
      || (input.dispatch_attempt_id !== undefined && !id(input.dispatch_attempt_id))
      || !build || typeof build !== 'object' || Array.isArray(build)
      || Object.keys(build).sort().join(',') !== 'approval_id,mode,run_id'
      || !id(build.run_id) || !id(build.approval_id) || !['comparison', 'standalone'].includes(build.mode)) die('invalid comparison launch');
    if (input.comparison_report !== undefined && (!input.comparison_report || typeof input.comparison_report !== 'object'
      || Array.isArray(input.comparison_report) || Buffer.byteLength(json(input.comparison_report)) > 16384)) die('invalid comparison report');
    const report = input.comparison_report;
    if (input.role === 'verifier' && build.mode === 'comparison') {
      const sha = value => typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
      const revision = report?.revision;
      const validRevision = input.multi_repo
        ? revision && typeof revision === 'object' && !Array.isArray(revision) && Object.keys(revision).length > 0 && Object.entries(revision).every(([alias, value]) => multiRepo.validAlias(alias) && sha(value))
        : sha(revision);
      if (!validRevision || !id(input.started_by) || !id(report?.round_id) || !Number.isSafeInteger(report.pass) || report.pass < 1
        || ![1, 2].includes(report.slot_count) || !Number.isSafeInteger(report.slot) || report.slot < 1 || report.slot > report.slot_count
        || (report.replaces !== undefined && !id(report.replaces)) || Object.keys(report).some(key => !['round_id', 'slot', 'pass', 'revision', 'slot_count', 'replaces'].includes(key))
        || input.worktree || input.from_remote_branch) die('invalid planned verification binding');
    }
    const recovery = input.recovery_replaces;
    if (recovery !== undefined && (input.role !== 'verifier' || build.mode !== 'comparison' || !recovery?.binding
      || Object.keys(recovery).length !== 1 || recovery.binding.reporter !== report?.replaces
      || recovery.binding.started_by !== input.started_by || recovery.binding.run_id !== build.run_id
      || recovery.binding.approval_id !== build.approval_id || recovery.binding.round_id !== report.round_id
      || recovery.binding.slot !== report.slot || recovery.binding.pass !== report.pass
      || !isDeepStrictEqual(recovery.binding.revision, report.revision))) die('invalid recovery replacement binding');
    threadName(input.thread_id);
    return { comparison_build: structuredClone(build), ...(input.comparison_report !== undefined ? { comparison_report: structuredClone(input.comparison_report) } : {}),
      ...(recovery ? { recovery_replaces: structuredClone(recovery) } : {}) };
  }
  checkPlannedVerifier(input, verifiedStarter = null) {
    if (input.role !== 'verifier' || input.comparison_build?.mode !== 'comparison') return;
    const starter = this.sessions[input.started_by];
    if (!starter || starter.thread_id !== input.thread_id || starter.role !== 'sub-lead' || starter.status !== 'ready'
      || starter.archived_pending || starter.comparison_launch !== 'started' || (starter.transport === 'native'
        ? verifiedStarter !== starter : !this.liveTmux()?.has(starter.name) || !this.comparisonPaneMatches(starter))
      || !isDeepStrictEqual(starter.comparison_build, input.comparison_build)) die('invalid comparison verification starter');
    const current = input.comparison_report;
    const children = [...Object.values(this.sessions), ...this.startingMeta.values()].filter(s => s.role === 'verifier' && s.name !== input.name && s.thread_id === input.thread_id
      && !['retired', 'refused'].includes(s.verifier_replacement?.launch)
      && s.started_by === starter.name && s.started_by_instance === starter.session_instance && s.comparison_report?.round_id === current.round_id);
    if (children.some(s => s.comparison_report.pass !== current.pass || s.comparison_report.slot_count !== current.slot_count
      || !isDeepStrictEqual(s.comparison_report.revision, current.revision))) die('comparison verification round conflicts');
    if (children.some(s => s.comparison_omission?.round_id === current.round_id && s.comparison_omission?.slot === current.slot)) die('comparison verification slot is omitted');
    const slot = children.filter(s => s.comparison_report.slot === current.slot);
    const predecessor = slot.find(s => s.name === current.replaces);
    if (predecessor?.transport === 'native' && !this.nativeOwners.confirmedVerifierExit(predecessor))
      die('native verifier exit unconfirmed');
    if (input.recovery_replaces) {
      const binding = input.recovery_replaces.binding;
      const original = this.comparison.recoverySession(input.thread_id, binding);
      const gone = original.transport === 'native' ? this.nativeOwners.confirmedVerifierExit(original)
        : this.liveTmux()?.has(original.name) === false;
      const custody = this.comparison.recoveryCustodyReceipt(input.thread_id, binding);
      if (original !== predecessor || !custody || !gone || this.startingNames.has(original.name)
        || original.comparison_launch !== 'started'
        || (custody.stop_required && !this.recoveryStopConfirmed(original, binding))) die('verifier custody or stop confirmation is pending');
    }
    if ((!current.replaces && slot.length) || (current.replaces && (!predecessor || predecessor.status !== 'stopped'
      || slot.some(s => s.comparison_report.replaces === current.replaces)))) die('invalid comparison verification replacement');
  }
  validateCaptureGrant(input, worktree) {
    const grant = input.comparison_capture_grant;
    if (grant === undefined) return null;
    const invalid = () => { throw Object.assign(new Error('invalid comparison capture grant'), { status: 409 }); };
    const id = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
    const exact = (obj, required, optional = []) => obj && typeof obj === 'object' && !Array.isArray(obj)
      && required.every(k => Object.hasOwn(obj, k)) && Object.keys(obj).every(k => required.includes(k) || optional.includes(k));
    if (input.role !== 'sub-lead' || input.purpose || input.assistant || input.project_lead || input.prompt_role
      || !exact(grant, ['thread_id', 'local_run_id', 'predecessors']) || grant.thread_id !== input.thread_id
      || !id(grant.local_run_id) || !Array.isArray(grant.predecessors) || !grant.predecessors.length
      || (input.comparison_build && input.comparison_build.run_id !== grant.local_run_id)) invalid();
    const sources = [];
    let knownBuild = input.comparison_build;
    const match = (spec, role) => {
      if (!exact(spec, ['name'], ['attempt_id', ...(role === 'sub-lead' ? ['reporters'] : [])])
        || typeof spec.name !== 'string' || !/^wc-[A-Za-z0-9_-]+$/.test(spec.name)
        || (spec.attempt_id !== undefined && !id(spec.attempt_id))) invalid();
      const record = this.sessions[spec.name];
      if (!record || record.role !== role || record.status !== 'stopped' || record.thread_id !== grant.thread_id
        || !record.session_instance || (spec.attempt_id !== undefined && record.attempt_id !== spec.attempt_id)
        || (record.comparison_build && (record.comparison_build.run_id !== grant.local_run_id
          || (knownBuild && !isDeepStrictEqual(record.comparison_build, knownBuild))))) invalid();
      if (record.comparison_build) knownBuild ||= record.comparison_build;
      return record;
    };
    for (const predecessor of grant.predecessors) {
      const parent = match(predecessor, 'sub-lead');
      if (!Array.isArray(predecessor.reporters) || !parent.worktree || path.resolve(parent.worktree) !== path.resolve(worktree)) invalid();
      sources.push({ name: parent.name, session_instance: parent.session_instance });
      for (const reporter of predecessor.reporters) {
        const record = this.sessions[reporter?.name];
        if (!record || !['worker', 'verifier'].includes(record.role)) invalid();
        match(reporter, record.role);
        if (record.started_by !== parent.name || (record.started_by_instance && record.started_by_instance !== parent.session_instance)) invalid();
        sources.push({ name: record.name, session_instance: record.session_instance });
      }
    }
    return { grant: structuredClone(grant), sources };
  }
  comparisonPaneMatches(record) {
    if (record.transport === 'native') return false;
    if (!record.comparison_instance) return false;
    const marker = this.tmux(['show-environment', '-t', `=${record.name}`, COMPARISON_TMUX_INSTANCE]);
    return marker.ok && marker.stdout.trim() === `${COMPARISON_TMUX_INSTANCE}=${record.comparison_instance}`;
  }
  hasManagedLaunch(session) {
    return !session.comparison_launch || session.comparison_launch === 'started'
      || (session.comparison_launch === 'starting' && this.comparisonPaneMatches(session));
  }
  replacementWorker(session) {
    const { sameRepositories } = require('./lib/native/selection');
    const members = Object.entries(session.repos || {});
    return Object.values(this.sessions).find(s => s !== session && s.role === 'worker' && s.thread_id === session.thread_id
      && s.status === 'stopped' && s.created_worktree && !s.worktree_removed && s.worktree === session.worktree
      && session.branch && s.branch === session.branch && sameRepositories(s.multi_repo, session.multi_repo)
      && (!session.replaced_checkout_from || session.replaced_checkout_from === s.name)
      && Object.keys(s.repos || {}).length === members.length
      && members.every(([alias, member]) => {
        const saved = s.repos?.[alias];
        return saved && !saved.worktree_removed && saved.path === member.path
          && saved.worktree === member.worktree && saved.branch === member.branch;
      }));
  }
  async checkReplacementWorker(input, worktree) {
    const selection = require('./lib/native/selection');
    const group = input.multi_repo;
    if (group && (!Array.isArray(group.repos) || !group.repos.length
        || group.repos.some(repo => !multiRepo.validAlias(repo?.alias) || typeof repo.path !== 'string'))) return null;
    const repos = group && Object.fromEntries(group.repos.map(({ alias, path: source }) =>
      [alias, { path: source, worktree: path.join(worktree, alias), branch: input.branch }]));
    const checkout = { thread_id: input.thread_id, worktree, branch: input.branch, multi_repo: group, repos };
    const predecessor = this.replacementWorker(checkout);
    if (!predecessor) return null;
    const members = repos ? Object.values(repos) : [{ path: input.project_dir, worktree, branch: input.branch }];
    const valid = await Promise.all(members.map(member =>
      selection.matchesCheckout(member.path, member.worktree, member.branch).catch(() => false)));
    return valid.every(Boolean) && this.replacementWorker(checkout) === predecessor ? predecessor : null;
  }
  transferWorkerWorktree(session) {
    const replaced = session.transport === 'native' ? this.replacementWorker(session) :
      Object.values(this.sessions).find(s => s !== session && s.role === 'worker' && s.thread_id === session.thread_id && s.created_worktree && s.worktree === session.worktree);
    if (replaced) { replaced.created_worktree = false; session.created_worktree = true; }
  }
  confirmComparisonLaunch(session) {
    session.comparison_launch = 'started';
    if (session.repos && session.role === 'worker' && !session.created_worktree) this.transferWorkerWorktree(session);
  }
  confirmNativeLaunch(session) {
    if (session.comparison_launch) session.comparison_launch = 'started';
    if (session.role === 'worker' && session.replaced_checkout === true && !session.created_worktree) this.transferWorkerWorktree(session);
  }
  verifierLaunchIdentity(record) {
    const binding = verifierReportBinding(record);
    return { thread_id: record.thread_id, binding, instance: record.session_instance, pane: record.comparison_instance };
  }
  verifierReplacement() {
    return this.verifierReplacementLedger ||= createVerifierReplacement({
      sessions: this.sessions, stateDir: this.stateDir,
      persistSessions: () => this.persistSessions(), withThreadLock: (...args) => this.withThreadLock(...args),
      withSessionLock: (...args) => this.withSessionLock(...args),
    });
  }
  comparisonLaunchState(record, live) {
    if (record.transport === 'native') {
      if (record.recovery_replaces && readVerifierGate(verifierGatePath(this.stateDir, record)) === 'retired')
        return record.verifier_replacement?.launch === 'refused' ? 'refused' : 'retired';
      return record.comparison_launch === 'started' ? 'started' : 'starting';
    }
    if (live === undefined) live = this.liveTmux();
    if (record.recovery_replaces && record.comparison_instance) {
      const state = readVerifierGate(verifierGatePath(this.stateDir, record));
      if (state === 'admitted') return 'started';
      if (state === 'retired') return record.verifier_replacement?.launch === 'refused' ? 'refused' : 'retired';
      return record.comparison_launch === 'prepared' && live && !live.has(record.name) ? 'absent' : 'starting';
    }
    if (record.comparison_launch === 'starting' && live?.has(record.name) && this.comparisonPaneMatches(record)) return 'started';
    if (record.comparison_launch === 'prepared' && live && !live.has(record.name)) return 'absent';
    // A dispatched command may still reach tmux after the service restarts, or its pane may
    // already have exited. Even a successful empty tmux listing cannot prove it never started.
    return 'starting';
  }
  comparisonReceipt(name, threadId, role, attemptId, token, caller, callerInstance) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    threadName(threadId);
    if (typeof role !== 'string' || !/^[a-z-]{1,40}$/.test(role) || typeof attemptId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(attemptId)) die('invalid receipt identity');
    const pending = this.startingMeta.get(name);
    const record = this.sessions[name]?.recovery_replaces ? this.sessions[name] : pending || this.sessions[name];
    if (!record) {
      const terminal = this.retiredRestarts.get(this.retireKey(name, threadId, attemptId));
      if (role === 'verifier' && terminal?.recovery_retired) {
        return { state: 'retired', thread_id: threadId, role, name, attempt_id: terminal.attempt_id };
      }
      if (role === 'verifier' && terminal?.recovery_refused && terminal.started_by === caller
        && terminal.token_hash === crypto.createHash('sha256').update(token || '').digest('hex')) {
        return { state: 'refused', thread_id: threadId, role, name, attempt_id: terminal.attempt_id };
      }
      throw Object.assign(new Error('start receipt not found'), { status: 404 });
    }
    const hasCallerProof = Boolean(caller && typeof token === 'string' && token && record.token === token);
    const matches = (COMPARISON_ROLES.has(role) || hasCallerProof) && !planning.isPlanning(record) && record.thread_id === threadId && record.role === role && (record.attempt_id
      ? (record.dispatch_attempt_id || record.attempt_id) === attemptId
      : typeof token === 'string' && !!token && !!record.token && token === record.token);
    if (!matches || (caller && record.started_by !== caller) || (callerInstance && record.started_by_instance !== callerInstance)) throw Object.assign(new Error('start receipt identity mismatch or incompatible legacy receipt'), { status: 409 });
    if (record.comparison_launch === 'cancelled' || this.cancelledStarts.has(name)) throw Object.assign(new Error('session start was cancelled'), { status: 409 });
    if (record.recovery_replaces) return this.recoveryLaunchReceipt(record, this.comparisonLaunchState(record));
    const state = pending || record.native_initial_pending ? 'starting' : ['prepared', 'starting'].includes(record.comparison_launch)
      ? this.comparisonLaunchState(record) : 'started';
    if (state === 'absent') throw Object.assign(new Error('start receipt not found'), { status: 404 });
    const result = { state, thread_id: threadId, role, name, attempt_id: attemptId };
    if (caller) { result.started_by = record.started_by; if (record.started_by_instance) result.started_by_instance = record.started_by_instance; if (record.session_instance) result.session_instance = record.session_instance; }
    if (record.comparison_build) result.comparison_build = structuredClone(record.comparison_build);
    if (state === 'started') { result.session = publicSession(record); delete result.session.token; }
    return result;
  }

  recoveryLaunchReceipt(record, state) {
    return { state, thread_id: record.thread_id, role: 'verifier', name: record.name, attempt_id: record.attempt_id,
      ...(state === 'started' ? { session_instance: record.session_instance, pane_generation: record.pane_generation } : {}),
      ...(state === 'started' && record.transport === 'native' ? { transport: 'native', account: record.account,
        native_runtime: record.native_runtime, native_initial: record.native_initial } : {}) };
  }

  async recordRecoveryRefusal(input, error) {
    if (!input?.recovery_replaces || !Number.isInteger(error.status) || error.status < 400 || error.status >= 500) return;
    let launch;
    try { launch = this.comparisonInput(input); } catch { return; }
    if (!launch?.recovery_replaces) return;
    const current = this.sessions[input.name];
    if (current) {
      if (current.thread_id === input.thread_id && current.attempt_id === input.attempt_id && current.token === input.token
        && isDeepStrictEqual(current.recovery_replaces, input.recovery_replaces) && current.comparison_launch === 'prepared'
        && current.verifier_replacement?.launch === 'prepared') {
        await this.verifierReplacement().refuse(this.verifierLaunchIdentity(current));
      }
      return;
    }
    if (this.startingNames.has(input.name)) return;
    const attempt = input.dispatch_attempt_id || input.attempt_id;
    const key = this.retireKey(input.name, input.thread_id, attempt);
    if (!this.retiredRestarts.has(key)) this.retiredRestarts.set(key, { name: input.name, thread_id: input.thread_id, restart_attempt: attempt,
      retired_at: new Date().toISOString(), recovery_refused: true, attempt_id: input.attempt_id, started_by: input.started_by,
      token_hash: crypto.createHash('sha256').update(input.token).digest('hex') });
    await this.ensureRetiredPersisted(key);
  }

  async modelCatalog(cli, dir) {
    const adapter = adapters[cli];
    if (!adapter?.modelCatalog) return { state: 'unknown', models: [] };
    try {
      const result = await adapter.modelCatalog(dir);
      if (Array.isArray(result)) return { state: 'known', models: result };
      return result?.state === 'known' && Array.isArray(result.models) ? { state: 'known', models: result.models } : { state: 'unknown', models: [] };
    } catch { return { state: 'unknown', models: [] }; }
  }
  async admitSplit(input, dir, cli) {
    const spec = adapters[cli]?.splitQuotas;
    if (!spec) {
      if (input.quota_pool != null) die('quota pool is not supported for this provider');
      return;
    }
    const pool = input.quota_pool;
    if (dir || (input.account?.id && input.account.id !== defaultAccount(cli))) die('Antigravity uses the default account');
    if (pool != null && !spec.pools.includes(pool)) die('invalid quota pool');
    const catalog = await this.modelCatalog(cli, dir);
    const row = catalog.models.find(item => item?.value === input.model || item?.id === input.model);
    const signInRefusal = async () => {
      const login = await this.observeSplitStatus(adapters[cli], dir);
      if (login.login_observation !== 'signed_in' || typeof input.sign_in_generation !== 'string' || input.sign_in_generation !== this.signInGeneration.generation) throw Object.assign(new Error('sign-in generation changed or is unknown'), { status: 409 });
    };
    // A confirmed omission from a fresh catalog is reported as such before family classification can hide it.
    if (pool && input.restart_attempt && catalog.state === 'known' && !row) {
      if (pool !== spec.defaultPool) await signInRefusal();
      throw Object.assign(new Error('model is unavailable on this machine'), { status: 409 });
    }
    const family = adapters[cli].poolForModel(input.model, row);
    if (!family || (pool && family !== pool) || (!pool && family !== spec.defaultPool)) throw Object.assign(new Error('model pool unavailable; upgrade or choose a supported model'), { status: 409 });
    if (pool && pool !== spec.defaultPool) {
      await signInRefusal();
      if (catalog.state !== 'known' || !row || (input.effort && Array.isArray(row.efforts) && row.efforts.length && !row.efforts.includes(input.effort))) throw Object.assign(new Error('model availability is unknown or unavailable'), { status: 409 });
    }
  }
  async retireIfUnadmitted(input, { requestUrl } = {}) {
    const { name, thread_id: threadId, attempt_id: attempt } = input || {};
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    threadName(threadId);
    if (typeof attempt !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(attempt)) die('attempt_id required');
    const matches = item => item.thread_id === threadId && (item.restart_attempt || item.dispatch_attempt_id || item.attempt_id) === attempt;
    const current = this.sessions[name], pending = this.startingMeta.get(name);
    if ((current && !matches(current)) || (pending && !matches(pending))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
    const done = requestUrl ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
    try {
      if (input.recovery_replaces !== undefined) {
        if (!current && !pending) {
          const binding = input.recovery_replaces?.binding;
          this.comparison.recoverySession(threadId, binding);
          if (!/^[A-Za-z0-9._-]{1,128}$/.test(input.verifier_attempt_id || '')) die('verifier attempt identity required');
          const key = this.retireKey(name, threadId, attempt);
          const prior = this.retiredRestarts.get(key);
          if (prior && (!prior.recovery_retired || prior.attempt_id !== input.verifier_attempt_id
            || !isDeepStrictEqual(prior.recovery_binding, binding))) {
            throw Object.assign(new Error('recovery retirement identity mismatch'), { status: 409 });
          }
          if (!prior) this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: attempt,
            retired_at: new Date().toISOString(), recovery_retired: true, attempt_id: input.verifier_attempt_id,
            recovery_binding: structuredClone(binding) });
          await this.ensureRetiredPersisted(key);
          return { state: 'retired', thread_id: threadId, role: 'verifier', name, attempt_id: input.verifier_attempt_id };
        }
        if (!current?.recovery_replaces || !isDeepStrictEqual(current.recovery_replaces, input.recovery_replaces)) {
          throw Object.assign(new Error('recovery retirement identity mismatch'), { status: 409 });
        }
        const state = await this.verifierReplacement().retire(this.verifierLaunchIdentity(current));
        if (state === 'retired' && this.comparisonPaneMatches(current)) this.tmux(['kill-session', '-t', `=${name}`]);
        // The gate belongs to the runner. It still needs the role receipt.
        return this.recoveryLaunchReceipt(current, current.transport === 'native' ? this.comparisonLaunchState(current) : state);
      }
      return await this.finishUnadmittedRetirement(name, threadId, attempt, pending, matches);
    } finally { done?.(); }
  }
  async finishUnadmittedRetirement(name, threadId, attempt, pending, matches) {
    if (pending) { try { await this.startingNames.get(name); } catch {} }
    const accepted = this.sessions[name];
    if (accepted) {
      if (!matches(accepted)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      if (!accepted.comparison_launch || accepted.comparison_launch === 'started') return { state: 'admitted', session: publicSession(accepted) };
      const state = this.comparisonLaunchState(accepted);
      if (state === 'started') {
        this.confirmComparisonLaunch(accepted);
        await this.persistSessions();
        return { state: 'admitted', session: publicSession(accepted) };
      }
      if (!['absent', 'cancelled'].includes(state) && accepted.comparison_launch !== 'cancelled') {
        throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
      }
    }
    const key = this.retireKey(name, threadId, attempt);
    if (!this.retiredRestarts.has(key)) this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: attempt, retired_at: new Date().toISOString() });
    await this.ensureRetiredPersisted(key);
    if (accepted && this.sessions[name] === accepted) {
      delete this.sessions[name];
      await this.persistSessions();
    }
    return { state: 'retired' };
  }
  async start(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid start body');
    if (input.role !== 'lead' && require('./lib/thread-round').pending(this, input.thread_id)) throw Object.assign(new Error('a new round is starting'), { status: 409 });
    if (input.role !== 'lead' && require('./lib/base-switch').preparing(this, input.thread_id)) throw Object.assign(new Error('a base switch is under way'), { status: 409 });
    const comparison = this.comparisonInput(input);
    // Obtain fresh evidence before the synchronous reservation checks. No
    // await between checking for conflicting launches and reserving the name.
    const parent = input.role === 'verifier' && comparison?.comparison_build?.mode === 'comparison'
      ? this.sessions[input.started_by] : null;
    const verifiedStarter = parent?.transport === 'native' && await require('./lib/native/build').alive(this, parent)
      ? parent : null;
    if (Object.hasOwn(input, 'comparison_capture_grant') && (input.role !== 'sub-lead' || input.purpose || input.assistant || input.project_lead || input.prompt_role)) die('invalid comparison capture grant');
    if (Object.hasOwn(input, 'package_coordinator') && (typeof input.package_coordinator !== 'boolean'
      || (input.package_coordinator === true && (input.role !== 'lead' || ['prompt_role', 'project_lead', 'assistant'].some(key => Object.hasOwn(input, key)))))) die('invalid start body');
    if (input.project_lead === true || input.prompt_role === 'project-lead') {
      if (input.role !== 'lead' || input.project_lead !== true || input.prompt_role !== 'project-lead' || typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir) || !input.project || !input.project_machine || Object.hasOwn(input, 'worktree') || Object.hasOwn(input, 'branch') || Object.hasOwn(input, 'assistant') || Object.hasOwn(input, 'from_remote_branch') || Object.hasOwn(input, 'default_branch')) die('invalid start body');
      input.multi_repo ? this.projectLead().multiFolder(input.multi_repo, threadName(input.thread_id)) : this.projectLead().folder(path.resolve(input.project_dir), input.thread_id);
      threadName(input.thread_id);
    }
    if (Object.hasOwn(input, 'project_lead_helper')) {
      if (input.project_lead_helper !== true || input.role !== 'researcher' || Object.hasOwn(input, 'project_lead') || Object.hasOwn(input, 'prompt_role') || Object.hasOwn(input, 'assistant') || typeof input.project_machine !== 'string' || !input.project_machine || (input.codex_mode !== undefined && !CODEX_MODES.includes(input.codex_mode)) || ['worktree', 'branch', 'from_remote_branch', 'default_branch', 'shared_tools'].some(key => Object.hasOwn(input, key))) die('invalid start body');
      if (input.project_dir !== undefined && (typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir))) die('invalid start body');
      if (input.multi_repo !== undefined) this.projectLead().multiFolder(input.multi_repo, threadName(input.thread_id));
      else if (typeof input.project_dir === 'string') this.projectLead().folder(path.resolve(input.project_dir), threadName(input.thread_id));
      else die('invalid start body');
      threadName(input.thread_id);
    }
    if (input.prompt_role === 'assistant' && (input.role !== 'lead' || input.assistant !== true)) die('invalid start body');
    if (input.assistant === true && Object.hasOwn(input, 'worktree') && (typeof input.worktree !== 'string' || path.resolve(input.worktree) !== path.join(this.stateDir, 'assistant'))) die('invalid start body');
    for (const key of ['role', 'cli', 'thread_id', 'token']) if (!input[key]) die(`missing ${key}`);
    if (input.purpose !== undefined) planning.validateStart(input);
    const drafting = planning.isPlanning(input);
    const restartAttempt = Object.hasOwn(input, 'restart_attempt') && input.restart_attempt !== undefined && input.restart_attempt !== null ? input.restart_attempt : null;
    if (restartAttempt !== null && (typeof restartAttempt !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(restartAttempt))) die('invalid restart_attempt');
    if (restartAttempt !== null && input.role !== 'lead') die('restart_attempt is only valid for lead sessions');
    if (input.idle_start !== undefined && typeof input.idle_start !== 'boolean') die('invalid idle_start');
    if (input.idle_start === true && (input.role !== 'lead' || !restartAttempt)) die('idle_start requires a lead restart_attempt');
    if (restartAttempt && this.successionAttempts?.get(`${input.thread_id}\0${restartAttempt}`)?.aborted) throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
    const name = input.name || this.sessionName(input.thread_id, input.role);
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    if (restartAttempt && input.required_native_protocol === 1) require('./lib/native/selection').checkRestart(this, input);
    const guard = restartAttempt || input.dispatch_attempt_id || input.attempt_id || null;
    const retiredError = () => Object.assign(new Error(drafting ? 'planning start was retired' : 'replacement start was retired'), { status: 409 });
    if (this.isRetiredStart(name, input.thread_id, guard)) throw retiredError();
    if (this.archiveFenced(input.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
    if (drafting && (this.closingThreads?.has(input.thread_id) || this.archivingThreads?.has(input.thread_id) || this.archivedThreads?.has(input.thread_id))) throw Object.assign(new Error('thread is archiving'), { status: 409 });
    // A retried request may find a finished launch or join an in-flight
    // start before preflight runs. Neither path may satisfy a native pin
    // with a terminal process, even when the session name matches.
    const admitted = item => {
      if (input.required_native_protocol !== undefined && (input.required_native_protocol !== 1
          || item.transport !== 'native' || item.native_runtime?.version !== 1
          || item.thread_id !== input.thread_id || item.role !== input.role || item.cli !== input.cli
          || item.token !== input.token)) {
        throw Object.assign(new Error('required native launch identity mismatch'), { status: 409 });
      }
      return publicSession(item);
    };
    const sameKind = item => (!drafting && !planning.isPlanning(item)) || planning.sameStart(item, input);
    const sameAdmission = item => {
      if (!item || (!guard && !item.attempt_id && !item.restart_attempt)) return true;
      if (guard && input.started_by && (item.name !== name || item.thread_id !== input.thread_id || item.role !== input.role || item.started_by !== input.started_by || (item.restart_attempt || item.dispatch_attempt_id || item.attempt_id || null) !== guard || item.token !== input.token || (item.started_by_instance && item.started_by_instance !== this.sessions[input.started_by]?.session_instance))) return false;
      if (!adapters[input.cli]?.splitQuotas && !adapters[item.cli]?.splitQuotas) return true;
      return item.thread_id === input.thread_id && (item.restart_attempt || item.dispatch_attempt_id || item.attempt_id || null) === guard && item.role === input.role && item.cli === input.cli &&
        (item.account || defaultAccount(item.cli)) === (input.account?.id || defaultAccount(input.cli)) &&
        (item.account_dir || null) === (input.account?.dir || null) &&
        (item.model || null) === (input.model || null) && (item.quota_pool || null) === (input.quota_pool || null) &&
        (item.sign_in_generation || null) === (input.sign_in_generation || null) && (item.effort || null) === (input.effort || null);
    };
    const checkComparison = item => {
      if (!isDeepStrictEqual(item?.comparison_capture_grant, input.comparison_capture_grant)
        || (input.comparison_capture_grant !== undefined && (!item || item.name !== name || item.thread_id !== input.thread_id
          || item.role !== input.role || item.token !== input.token || (item.attempt_id || null) !== (input.attempt_id || null)))) {
        throw Object.assign(new Error('comparison launch identity mismatch'), { status: 409 });
      }
      if (!comparison && !item?.comparison_launch) return;
      if (!comparison || !item || item.thread_id !== input.thread_id || item.role !== input.role
        || item.attempt_id !== input.attempt_id || item.dispatch_attempt_id !== input.dispatch_attempt_id || item.token !== input.token
        || !isDeepStrictEqual(item.comparison_build, comparison.comparison_build)
        || !isDeepStrictEqual(item.comparison_report, comparison.comparison_report)
        || !isDeepStrictEqual(item.recovery_replaces, comparison.recovery_replaces)) throw Object.assign(new Error('comparison launch identity mismatch'), { status: 409 });
    };
    let prepared = null;
    if (this.sessions[name] && (!this.startingNames.has(name) || (!comparison && this.sessions[name].transport !== 'native'))) {
      const existing = this.sessions[name];
      checkComparison(existing);
      if (!sameKind(existing) || !sameAdmission(existing)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      if ((restartAttempt || existing.restart_attempt)
        && (existing.thread_id !== input.thread_id || existing.role !== input.role || (existing.restart_attempt || null) !== restartAttempt)) {
        throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      }
      if (existing.native_initial_pending) throw Object.assign(new Error('native role input unconfirmed'), { status: 503, code: 'native_role_pending' });
      if (existing.comparison_launch === 'cancelled') throw Object.assign(new Error('session start was cancelled'), { status: 409 });
      if (!['prepared', 'starting'].includes(existing.comparison_launch)) return admitted(existing);
      const state = this.comparisonLaunchState(existing);
      if (state === 'started') {
        this.confirmComparisonLaunch(existing);
        await this.persistSessions();
        return admitted(existing);
      }
      if (state !== 'absent') throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
      prepared = existing;
    }
    // The hub repeats a start it got no answer to, under the same name. Join the one still
    // running rather than create a second worktree and tmux session for it.
    if (this.startingNames.has(name)) {
      const meta = this.startingMeta?.get(name) || null;
      checkComparison(meta);
      if (!sameKind(meta) || !sameAdmission(meta)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      if ((restartAttempt || meta?.restart_attempt)
        && (!meta || meta.thread_id !== input.thread_id || meta.role !== input.role || (meta.restart_attempt || null) !== restartAttempt)) {
        throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      }
      const started = await this.startingNames.get(name);
      if (this.isRetiredStart(name, input.thread_id, guard)) throw retiredError();
      return admitted(started);
    }
    if (comparison) {
      if (typeof input.expected_version !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(input.expected_version)) die('invalid expected_version');
      if (input.expected_version !== this.version) throw Object.assign(new Error('comparison launch version mismatch'), { status: 409 });
      if (this.closingThreads?.has(input.thread_id) || this.archivingThreads?.has(input.thread_id) || this.archivedThreads?.has(input.thread_id)) {
        throw Object.assign(new Error('thread is archiving'), { status: 409 });
      }
      this.checkPlannedVerifier(input, verifiedStarter);
    }
    const reserveStart = () => {
      if (input.role !== 'lead' && require('./lib/thread-round').pending(this, input.thread_id)) throw Object.assign(new Error('a new round is starting'), { status: 409 });
      if (input.role !== 'lead' && require('./lib/base-switch').preparing(this, input.thread_id)) throw Object.assign(new Error('a base switch is under way'), { status: 409 });
      if (this.startingNames.has(name)) {
        const meta = this.startingMeta.get(name);
        checkComparison(meta);
        if (!sameKind(meta) || !sameAdmission(meta)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
        return { starting: this.startingNames.get(name) };
      }
      this.startingMeta.set(name, { name, role: input.role, thread_id: input.thread_id, restart_attempt: restartAttempt, cli: input.cli, model: input.model || null,
      effort: input.effort || null, quota_pool: input.quota_pool || null, sign_in_generation: input.sign_in_generation || null,
      account: input.account?.id || defaultAccount(input.cli), account_dir: input.account?.dir || null,
      started_by: input.started_by, started_by_instance: this.sessions[input.started_by]?.session_instance,
      attempt_id: input.attempt_id, dispatch_attempt_id: input.dispatch_attempt_id, token: input.token, ...(input.comparison_capture_grant !== undefined ? { comparison_capture_grant: structuredClone(input.comparison_capture_grant) } : {}),
      ...(drafting ? { purpose: input.purpose, input_commit: input.input_commit, input_members: input.input_members || {} } : {}),
      ...(comparison ? { ...comparison, comparison_launch: 'starting' } : {}) });
      const starting = this.startNamed(input, name, restartAttempt, prepared);
      this.startingNames.set(name, starting);
      return { starting };
    };
    const { starting } = await this.withThreadLock(input.thread_id, reserveStart);
    try {
      const started = await starting;
      if (this.isRetiredStart(name, input.thread_id, guard)) throw retiredError();
      return admitted(started);
    } finally { this.startingNames.delete(name); this.startingMeta.delete(name); this.sweepAgyTools(); this.cancelledStarts.delete(name); }
  }
  async startNamed(input, name, restartAttempt = null, prepared = null) {
    if (this.nativeOwners?.reserved(name)) die('name belongs to a native session');
    const adapter = adapters[input.cli];
    if (!adapter) die(`cli must be ${listWords(connectors.list().map(m => m.cli))}`);
    const selection = require('./lib/native/selection');
    const options = startOptions(input);
    selection.preflight(this, { ...input, ...options }, adapter);
    const nativeRequired = input.required_native_protocol === 1 || selection.required(this, input);
    let stoppedGroupLead = false;
    if (nativeRequired && input.role === 'lead' && input.multi_repo && input.worktree && !restartAttempt && !input.started_by
        && !input.assistant && !input.project_lead && !input.project_lead_helper) {
      const saved = Object.values(this.sessions).find(s => s.role === 'lead' && s.thread_id === input.thread_id
        && s.worktree === input.worktree && s.branch === input.branch);
      stoppedGroupLead = Boolean(saved && await selection.stoppedLeadRestart(this, input, saved));
      if (!stoppedGroupLead) throw Object.assign(new Error('saved group lead workspace unavailable or changed'), { status: 409 });
    }
    await this.versionGate(input.cli);
    const account = input.account || { id: defaultAccount(input.cli), dir: null };
    if (!account || typeof account.id !== 'string') die('invalid account');
    if (!connectors.manifest(input.cli).models.efforts.length) options.effort = null;
    const createdWorktree = prepared?.created_worktree ?? (input.assistant !== true && input.project_lead !== true && input.project_lead_helper !== true && !input.worktree);
    const workerWorktree = prepared?.worktree || input.worktree;
    const reserved = input.role === 'worker' && workerWorktree ? this.checkoutKey(workerWorktree) : null;
    if (reserved) this.refuseSharedWorktree(reserved, name);
    let created = null;
    try {
      let predecessor = null;
      if (input.role === 'worker' && input.worktree && adapter.native && !prepared && selection.enrolled(this.options, input.project_dir)) {
        predecessor = await this.checkReplacementWorker(input, path.resolve(input.worktree));
        const { role, cli, assistant, project_lead, project_lead_helper } = input;
        const { permission_mode, codex_mode } = options;
        const grant = selection.commandAccess(this.options, {
          role, cli, permission_mode, codex_mode, assistant, project_lead, project_lead_helper, project: input.project_dir,
        });
        if (!predecessor && (grant || (nativeRequired && input.comparison_build)))
          throw Object.assign(new Error('replacement worker checkout unavailable or changed'), { status: 409 });
      }
      const dir = accountDir(account.dir, account.id);
      if (!dir && account.id !== defaultAccount(input.cli)) die('invalid default account');
      if (dir) adapter.seed(dir, account.id);
      await adapter.prepare?.(dir);
      await this.admitSplit(input, dir, input.cli);
      if (this.isRetiredStart(name, input.thread_id, restartAttempt || input.dispatch_attempt_id || input.attempt_id)) throw Object.assign(new Error('replacement start was retired'), { status: 409 });
      if (this.archiveFenced(input.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      if (this.cancelledStarts.has(name)) die('session start was cancelled');
      const projectLeadFolder = (input.project_lead || input.project_lead_helper)
        ? (input.multi_repo ? this.projectLead().multiFolder(input.multi_repo, input.thread_id) : this.projectLead().folder(input.project_dir, input.thread_id))
        : undefined;
      const rolePrompt = composeRolePrompt(projectLeadFolder ? { ...input, project_lead_folder: projectLeadFolder } : input);
      const promptPath = path.join(this.stateDir, 'prompts', `${name}.md`);
      await atomicWrite(promptPath, rolePrompt);
      if (prepared) {
        const stat = await fsp.stat(prepared.worktree).catch(() => null);
        if (!stat?.isDirectory() || (input.worktree && path.resolve(input.worktree) !== prepared.worktree)) {
          throw Object.assign(new Error('saved comparison checkout is unavailable or changed'), { status: 409 });
        }
        const { worktree, branch, default_branch: defaultBranch, repository_default: repositoryDefault, repos, primary_worktree } = prepared;
        created = { worktree, branch, defaultBranch, repository_default: repositoryDefault, repos, primary_worktree };
      } else created = await this.createWorktree(input, name, stoppedGroupLead || Boolean(predecessor));
      // Later starts are sent each member's base, so the saved group carries it from the first.
      if (created.repos && input.multi_repo && !input.project_lead && !input.project_lead_helper) {
        input.multi_repo = { ...input.multi_repo, repos: input.multi_repo.repos.map(member => created.repos[member.alias]?.default_branch
          ? { ...member, default_branch: created.repos[member.alias].default_branch } : member) };
      }
      return await this.startIn(input, name, adapter, account, dir, options, createdWorktree, created, promptPath, rolePrompt, restartAttempt, prepared, stoppedGroupLead, predecessor?.name);
    } catch (error) {
      if (input._multiTransaction && !this.sessions[name]) await this.rollbackMulti(input._multiTransaction);
      if (createdWorktree && created?.worktree && !prepared && !this.sessions[name] && !planning.isPlanning(input) && !input._multiTransaction && !this.nativeOwners?.reserved(name) && input.project_dir) {
        await this.inRepoQueue(input.project_dir, async () => {
          await commandAsync('git', ['-C', input.project_dir, 'worktree', 'remove', '--force', created.worktree]);
          if (created.created_branch && created.branch) await commandAsync('git', ['-C', input.project_dir, 'branch', '-D', created.branch]);
        }).catch(cleanup => this.log(cleanup));
      }
      if (planning.isPlanning(input) && !this.sessions[name]) {
        const owner = this.nativeOwners.owners.get(name);
        if (owner?.planningAttempt === input.attempt_id && owner.thread === input.thread_id)
          await this.nativeOwners.stop(owner.launch).catch(cleanup => this.log(cleanup));
        await this.removePlanningCheckout(name).catch(cleanup => this.log(cleanup));
      }
      const retired = planning.isPlanning(input) && this.isRetiredStart(name, input.thread_id, input.attempt_id);
      if (retired) throw Object.assign(new Error('planning start was retired'), { status: 409 });
      throw error;
    } finally {
      if (input._multiTransaction?.branch && input.role === 'worker') this.startingBranches.delete(input._multiTransaction.branch);
      delete input._multiTransaction;
      if (reserved) this.startingWorktrees.delete(reserved);
      if (created?.branch && input.role === 'worker') this.startingBranches.delete(created.branch);
    }
  }
  launchEnv(session, adapter, codexHome, sessionTmpDir, generation) {
    const manifest = adapter.onTurnEnded ? connectors.manifest(session.cli) : null;
    const originAccount = adapter.onTurnEnded && (session.account || (manifest && defaultAccount(session.cli)));
    const env = [['PATH', process.env.PATH || ''], ['WHEELCHAIR_LANE', '1'], ...(adapter.sessionNameEnv ? [['WHEELCHAIR_SESSION_NAME', session.name]] : []), ...(session.primary_worktree ? [['WHEELCHAIR_PRIMARY_WORKTREE', session.primary_worktree]] : []), ...(session.repos ? [['WHEELCHAIR_REPOS', Object.keys(session.repos).join(',')]] : []), ['WHEELCHAIR_STATE_DIR', this.stateDir], ['WHEELCHAIR_MACHINE_ORIGIN', `http://${this.config.host}:${this.config.port}`], ...(originAccount ? [['WHEELCHAIR_ACCOUNT', originAccount], ['WHEELCHAIR_PANE_GENERATION', String(generation || session.pane_generation || 1)]] : []), ...Object.entries(codexHome ? { ...adapter.loginEnv(session.account_dir), CODEX_HOME: codexHome } : adapter.loginEnv(session.account_dir))];
    if (sessionTmpDir) {
      env.push(['TMPDIR', sessionTmpDir], ...Object.entries(adapter.tmpEnv?.(sessionTmpDir) || {}));
    }
    return env;
  }
  async startIn(input, name, adapter, account, dir, options, createdWorktree, created, promptPath, rolePrompt, restartAttempt = null, prepared = null, stoppedGroupLead = false, predecessor = null) {
    const worktree = created.worktree;
    const guard = restartAttempt || input.dispatch_attempt_id || input.attempt_id || null;
    const captureGrant = prepared ? (prepared.comparison_capture_grant ? { grant: prepared.comparison_capture_grant, sources: prepared.comparison_capture_sources } : null) : this.validateCaptureGrant(input, worktree);
    const session = { name, role: input.role, cli: input.cli, account: account.id, account_dir: dir, permission_mode: options.permission_mode, codex_mode: options.codex_mode, model: input.model || null, effort: options.effort, compaction_limit: options.compaction_limit, thread_id: input.thread_id, token: input.token, pane_generation: 1, pane_started_ms: Date.now(), pane_baseline: { generation: 1, offset: 0 }, session_instance: prepared?.session_instance || crypto.randomUUID(),
      ...(captureGrant ? { comparison_capture_grant: captureGrant.grant, comparison_capture_sources: captureGrant.sources } : {}),
      quota_pool: input.quota_pool || null, sign_in_generation: input.sign_in_generation || null,
      ...(input.dispatch_attempt_id ? { dispatch_attempt_id: input.dispatch_attempt_id } : {}),
      worktree, created_worktree: createdWorktree, attempt_id: input.attempt_id || null, started_by: input.started_by || null,
      ...(input.started_by && this.sessions[input.started_by]?.thread_id === input.thread_id && this.sessions[input.started_by]?.session_instance ? { started_by_instance: this.sessions[input.started_by].session_instance } : {}),
      ...(input.comparison_build ? { comparison_build: structuredClone(input.comparison_build), ...(input.comparison_report !== undefined ? { comparison_report: structuredClone(input.comparison_report) } : {}), comparison_launch: 'prepared', comparison_instance: prepared?.comparison_instance || crypto.randomUUID() } : {}),
      ...(input.recovery_replaces ? { recovery_replaces: structuredClone(input.recovery_replaces),
        ...(prepared?.verifier_replacement ? { verifier_replacement: structuredClone(prepared.verifier_replacement) } : {}) } : {}),
      ...(restartAttempt ? { restart_attempt: restartAttempt } : {}),
      ...(input.idle_start === true ? { idle_start: true } : {}),
      ...(planning.isPlanning(input) ? { purpose: input.purpose, input_commit: input.input_commit, input_members: input.input_members || {} } : {}),
      branch: input.assistant === true || input.project_lead === true || input.project_lead_helper === true || planning.isPlanning(input) ? null : created.branch || input.branch || null, default_branch: input.assistant === true || input.project_lead === true || input.project_lead_helper === true ? null : created.defaultBranch || input.default_branch || input.defaultBranch || null,
      ...(created.repository_default ? { repository_default: created.repository_default } : {}),
      ...(created.repos ? { repos: created.repos, primary_worktree: created.primary_worktree, multi_repo: input.multi_repo } : {}),
      ...(input.assistant === true ? { assistant: true } : {}),
      ...(input.project_lead === true ? { project_lead: true, project_dir: input.project_dir, ...(input.multi_repo ? { multi_repo: input.multi_repo } : {}) } : {}),
      ...(input.project_lead_helper === true ? { project_lead_helper: true, project_machine: input.project_machine, ...(input.project_dir ? { project_dir: input.project_dir } : {}), ...(input.multi_repo ? { multi_repo: input.multi_repo } : {}) } : {}),
      cli_session_id: input.cli_session_id || crypto.randomUUID(), status: 'starting', created_at: new Date().toISOString() };
    if (adapter.recordLaunch) adapter.recordLaunch(session, await this.versionGate(input.cli));
    let windowsTools;
    this.startingToolPins ||= new Set();
    this.startingToolPins.add(session);
    try {
    const guarded = Boolean(session.comparison_launch);
    const recovery = session.recovery_replaces ? this.verifierLaunchIdentity(session) : null;
    // systemd-run scope prevents service restarts killing tmux; installer sets KillMode=process too.
    // Both asynchronous, like the git above: a slow systemd-run must not hold up the service.
    const checkCancelledOrRetired = (kill = false) => {
      if (this.archiveFenced(input.thread_id)) {
        if (kill && (!recovery || this.comparisonPaneMatches(session))) this.tmux(['kill-session', '-t', `=${name}`]);
        throw Object.assign(new Error('thread is archiving'), { status: 409 });
      }
      if (this.isRetiredStart(name, input.thread_id, guard) || this.successionAttempts?.get(`${input.thread_id}\0${restartAttempt}`)?.aborted) {
        if (kill && (!recovery || this.comparisonPaneMatches(session))) this.tmux(['kill-session', '-t', `=${name}`]);
        throw Object.assign(new Error('replacement start was retired'), { status: 409 });
      }
      if (this.cancelledStarts.has(name) || session.comparison_launch === 'cancelled'
        || (guarded && (this.closingThreads?.has(input.thread_id) || this.archivingThreads?.has(input.thread_id) || this.archivedThreads?.has(input.thread_id)))) {
        if (guarded ? this.comparisonPaneMatches(session) : kill) this.tmux(['kill-session', '-t', `=${name}`]);
        die('session start was cancelled');
      }
    };
    await this.admitSplit(input, dir, input.cli);
    checkCancelledOrRetired();
    const selection = require('./lib/native/selection');
    if (predecessor) {
      session.replaced_checkout_from = predecessor;
      if (!this.replacementWorker(session))
        throw Object.assign(new Error('replacement worker checkout unavailable or changed'), { status: 409 });
      session.replaced_checkout = true;
    }
    const profile = !prepared && selection.select(this, { ...input, permission_mode: options.permission_mode, codex_mode: options.codex_mode }, adapter, session, {
      guarded, recovery, planning: planning.isPlanning(input), restartAttempt,
      stoppedRestart: input.multi_repo ? stoppedGroupLead : await selection.stoppedLeadRestart(this, input, session),
    });
    if ((input.required_native_protocol !== undefined && input.required_native_protocol !== 1)
        || (!profile && (input.required_native_protocol === 1 || selection.required(this, input)))) {
      throw Object.assign(new Error('required native launch unavailable'), { status: 409 });
    }
    if (profile) {
      return await require('./lib/native/lead').start(this, session, input, adapter, promptPath, rolePrompt, profile);
    }
    delete session.replaced_checkout;
    delete session.replaced_checkout_from;
    if (guarded) { this.sessions[name] = session; await this.persistSessions(); }
    if (recovery) await this.verifierReplacement().prepare(recovery);
    const launch = await this.prepareLaunch(input, session, adapter, worktree, promptPath, rolePrompt, false);
    windowsTools = launch.windowsTools;
    const commandText = recovery
      ? [process.execPath, path.join(__dirname, 'lib', 'verifier-launch-gate.js'), verifierGatePath(this.stateDir, session)].map(shellQuote).join(' ') + ` && exec ${launch.commandText}`
      : launch.commandText;
    const tmuxArgs = ['new-session', '-d', '-s', name, '-x', '200', '-y', '50', '-c', worktree,
      ...(guarded ? ['-e', `${COMPARISON_TMUX_INSTANCE}=${session.comparison_instance}`] : []), commandText];
    checkCancelledOrRetired();
    if (guarded) {
      const live = this.liveTmux();
      if (!live || live.has(name)) throw Object.assign(new Error('comparison launch target is occupied or unknown'), { status: 409 });
      // A restart may reuse a prepared record. Once dispatch is recorded, absence alone is
      // ambiguous because the launch command can outlive the machine service.
      if (recovery) await this.verifierReplacement().enter(recovery);
      session.comparison_launch = 'starting';
      await this.persistSessions();
    }
    checkCancelledOrRetired();
    const scopeCommand = guarded
      // The wrapper can itself fail before running tmux. An acknowledgement on its stdout
      // distinguishes that case from a tmux failure or an interrupted wrapper.
      ? ['/bin/sh', '-c', 'printf "%s\\n" "$1" && shift && exec tmux "$@"', 'wheelchair-scope', COMPARISON_SCOPE_ENTERED, ...tmuxArgs]
      : ['tmux', ...tmuxArgs];
    let scoped = process.platform === 'darwin' ? { ok: false } : await commandAsync('systemd-run', ['--user', '--scope', `--description=wheelchair ${name}`, ...scopeCommand]);
    checkCancelledOrRetired(scoped.ok);
    if (guarded && process.platform !== 'darwin' && !scoped.ok) {
      if (this.comparisonPaneMatches(session)) scoped = { ok: true };
      else {
        const live = this.liveTmux();
        if (scoped.status === null || scoped.stdout.split('\n').includes(COMPARISON_SCOPE_ENTERED) || !live || live.has(name)) {
          throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
        }
      }
    }
    const result = scoped.ok ? scoped : await commandAsync('tmux', tmuxArgs);
    checkCancelledOrRetired(result.ok);
    if (!result.ok && !(guarded && this.comparisonPaneMatches(session))) {
      if (guarded) throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
      die(result.stderr.trim() || 'tmux session failed to start');
    }
    if (recovery && this.comparisonLaunchState(session) !== 'started') throw Object.assign(new Error('verifier admission receipt pending'), { status: 503 });
    if (input.project_lead === true) {
      session.project_lead_consultation = true;
      if (input.prompt_role === 'project-lead') session.follow_update_protocol = 2;
    }
    const priorSession = this.sessions[name];
    if (priorSession && priorSession.session_instance !== session.session_instance && priorSession.follow_updates) {
      await this.retainLegacySubmitsOnStop(priorSession);
    }
    this.sessions[name] = session;
    if (guarded) this.confirmComparisonLaunch(session);
    else if (created.repos && input.role === 'worker' && input.worktree) this.transferWorkerWorktree(session);
    } catch (error) {
      if (this.cancelledStarts.has(name) && this.sessions[name] === session && session.comparison_launch) {
        if (session.transport === 'native') {
          await require('./lib/native/build').cancelStart(this, session);
        } else if (this.liveTmux()?.has(name) === false) {
          session.comparison_launch = 'cancelled';
          session.status = 'stopped';
          session.stopped_at = new Date().toISOString();
          await this.persistSessions();
        }
      }
      if (session.native_initial_pending && this.sessions[name] === session && session.status === 'ready'
          && (!error.status || error.status >= 500)) {
        throw Object.assign(new Error('native role input unconfirmed'), { status: 503, code: 'native_role_pending' });
      }
      if (session.comparison_launch !== 'starting') {
        try { await this.win?.removeReady(name); } catch (cleanupError) { this.log(cleanupError); }
        await this.removeMcpConfig(name);
      }
      throw error;
    } finally { this.startingToolPins.delete(session); }
    if (windowsTools) this.win?.afterLaunch(session);
    await this.persistSessions();
    try {
      await fsp.appendFile(path.join(this.stateDir, 'session-ledger.jsonl'), `${json({ at: new Date().toISOString(), name, role: input.role, provider: connectors.manifest(input.cli).provider, model: input.model || null, account_dir: dir, cli_session_id: session.cli_session_id, thread_id: input.thread_id })}\n`);
    } catch (error) { console.error('session ledger append failed:', error.message); }
    // Succession requires its attempt-specific readiness before activation.
    await this.checkReady(session, { deferReady: !session.restart_attempt && !session.idle_start });
    const fencedAtPublish = this.archiveFenced(input.thread_id);
    if (fencedAtPublish || this.isRetiredStart(name, input.thread_id, guard)) {
      this.tmux(['kill-session', '-t', `=${name}`]);
      if (!this.liveTmux()?.has(name)) {
        this.clearSubmitState(name);
        this.abortToolRuns(name);
        await this.removeMcpConfig(name);
        session.status = 'stopped';
        session.stopped_at = new Date().toISOString();
        session.retired = true;
        await this.persistSessions();
        if (planning.isPlanning(session)) await this.removePlanningCheckout(name);
      }
      throw Object.assign(new Error(fencedAtPublish ? 'thread is archiving' : 'replacement start was retired'), { status: 409 });
    }
    return session;
  }
  async assertProtectedIdle(session, adapter) {
    const name = session.name;
    if (session.transport === 'native') {
      const handle = this.nativeOwners.owners.get(name);
      if (!this.nativeOwners.matches(handle, session)
          || !require('./lib/native/lifecycle').idle(await this.nativeOwners.inspect(handle.launch))) {
        throw Object.assign(new Error('native session is not idle'), { status: 409 });
      }
      return;
    }
    const busy = () => session.compacting || session.prompt_open || session.turn_active ||
      this.submitting?.has(name);
    if (busy()) {
      throw Object.assign(new Error('session is busy'), { status: 409 });
    }
    if (session.hook_transport === 'structured-stop' && Object.values(session.accepted_submits || {}).some(item => item.structured_completion_id)) {
      throw Object.assign(new Error('session is busy'), { status: 409 });
    }
    if (session.protected_submits && typeof adapter?.submissionOutcome === 'function') {
      for (const [pendingId, boundary] of Object.entries(session.protected_submits)) {
        const outcome = await adapter.submissionOutcome({ ...session, protected_submit: boundary });
        if (outcome && outcome.id === pendingId && (outcome.state === 'done' || outcome.state === 'aborted')) {
          if (session.protected_submit?.id === pendingId) session.protected_submit.state = outcome.state;
          if (session.accepted_submits?.[pendingId]) session.accepted_submits[pendingId].state = outcome.state;
          delete session.protected_submits[pendingId];
        }
      }
      if (!Object.keys(session.protected_submits).length) {
        session.turn_active = false;
        await this.persistSessions();
      }
    } else if (session.protected_submit?.state === 'running' && typeof adapter?.submissionOutcome === 'function') {
      const outcome = await adapter.submissionOutcome(session);
      if (outcome && outcome.id === session.protected_submit.id && (outcome.state === 'done' || outcome.state === 'aborted')) {
        session.protected_submit.state = outcome.state;
        if (session.accepted_submits?.[outcome.id]) session.accepted_submits[outcome.id].state = outcome.state;
        session.turn_active = false;
        await this.persistSessions();
      }
    }
    if (busy() || Object.keys(session.protected_submits || {}).length > 0 || session.protected_submit?.state === 'running' || Object.values(session.accepted_submits || {}).some(item => item.state === 'running')) {
      throw Object.assign(new Error('session is busy'), { status: 409 });
    }
    let pane;
    try { pane = this.pane(name); } catch { throw Object.assign(new Error('session is not running'), { status: 409 }); }
    if ((await adapter?.idleTurnState?.(session, pane))?.state === 'busy') throw Object.assign(new Error('session is busy'), { status: 409 });
    if (!this.readyText(session, pane) || /\besc to interrupt\b/i.test(pane)) throw Object.assign(new Error('session is busy'), { status: 409 });
  }
  manifestFor(cli) {
    return connectors.manifest(cli);
  }
  async switchSession(name, input) {
    if (this.sessions[name]?.transport === 'native') die('native session switching unavailable');
    this.switchRequests ||= new Map();
    const previous = this.switchRequests.get(name) || Promise.resolve();
    const request = previous.catch(() => {}).then(() => this.withSessionLock(name, () => this.withHookLock(name, () => this.acceptSwitch(name, input))));
    this.switchRequests.set(name, request);
    try {
      return await request;
    } finally {
      if (this.switchRequests.get(name) === request) this.switchRequests.delete(name);
    }
  }
  async acceptSwitch(name, input) {
    const session = this.managed(name), adapter = adapters[session.cli];
    this.assertSuccessionInput(session);
    if (!connectors.manifest(session.cli)?.capabilities.liveSwitch) die('unsupported cli');
    const isProtected = input?.protected === true;
    if (input?.protected !== undefined && typeof input.protected !== 'boolean') die('invalid switch body');
    if (isProtected && (session.role !== 'lead' || typeof adapter?.onTurnEnded !== 'function')) die('protected switch requires a supported lead session');
    const validModel = isProtected ? (input.model === undefined || input.model === null || typeof input.model === 'string') : (input.model === null || typeof input.model === 'string');
    const validEffort = !Object.hasOwn(input || {}, 'effort') || input.effort === null || (typeof input.effort === 'string' && (isProtected ? isSafeEffort(input.effort) : EFFORTS.includes(input.effort)));
    const validProtected = !isProtected || (typeof input.from === 'string' && input.from.length > 0 && Number.isInteger(input.source_generation) && input.source_generation >= 1);
    if (!input || typeof input.switch_id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.switch_id) || !input.account || typeof input.account.id !== 'string' || !Object.hasOwn(input.account, 'dir') || !validModel || !validEffort || !validProtected || !(session.assistant === true && input.assistant === true) && (typeof input.project !== 'string' || !input.project || path.basename(input.project) !== input.project || typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir))) die('invalid switch body');
    const stripSlash = value => (typeof value === 'string' && value.length > 1 ? value.replace(/\/+$/, '') || '/' : value);
    if (session.project_lead && (input.project_lead !== true || stripSlash(input.project_dir) !== stripSlash(session.project_dir) || (!session.multi_repo && input.project !== path.basename(session.project_dir)))) die('invalid switch body');
    const dir = accountDir(input.account.dir, input.account.id);
    if (!dir && input.account.id !== defaultAccount(session.cli)) die('invalid default account');
    session.switches ||= {};
    const prior = Object.hasOwn(session.switches, input.switch_id) ? session.switches[input.switch_id] : null;
    if (prior) {
      if ((prior.protected || isProtected) && (prior.state === 'done' || prior.state === 'failed')) {
        return { accepted: true, ...this.getSwitchStatus(name, input.switch_id) };
      }
      return { accepted: true, switch_id: input.switch_id, state: prior.state };
    }
    if (leadInput.hasUnsettledLeadInput(session)) throw Object.assign(new Error('lead input or turn completion is unsettled'), { status: 409 });
    if (this.protectedReadiness?.has(session) || Object.values(session.switches).some(item => item.state === 'running')) throw Object.assign(new Error('switch already running'), { status: 409 });
    const live = this.liveTmux();
    if (!live || !live.has(name)) throw Object.assign(new Error('session is not running'), { status: 409 });
    if (isProtected) {
      const currentAccount = session.account || defaultAccount(session.cli);
      const currentGeneration = session.pane_generation || 1;
      if (input.from !== currentAccount || input.source_generation !== currentGeneration) throw Object.assign(new Error('stale switch source'), { status: 409 });
      if (session.status !== 'ready') throw Object.assign(new Error('session is busy'), { status: 409 });
      await this.assertProtectedIdle(session, adapter);
      if (this.sessions[name] !== session || session.status !== 'ready' || session.end_reason) {
        throw Object.assign(new Error('session is not running'), { status: 409 });
      }
    }
    const resolvedModel = isProtected ? (input.model ?? session.model ?? null) : input.model;
    const resolvedEffort = !connectors.manifest(session.cli).models.efforts.length
      ? null
      : isProtected
        ? (typeof input.effort === 'string' ? input.effort : (session.effort || session.source_effort || null))
        : (Object.hasOwn(input, 'effort') ? input.effort : (session.effort ?? null));
    const { switches: _ignoredSwitches, ...snapshotBase } = session;
    const snapshot = JSON.parse(json(snapshotBase));
    const sw = {
      state: 'running',
      model: resolvedModel,
      effort: resolvedEffort,
      ...(session.role === 'lead' && typeof adapter?.onTurnEnded === 'function' ? { source_pane: paneSnapshot(session, session.cli, defaultAccount(session.cli)) } : {}),
      ...(isProtected ? {
        protected: true,
        from: input.from,
        source_generation: input.source_generation,
        target_generation: (snapshot.pane_generation || 1) + 1,
        account: input.account,
        dir,
        project: input.project,
        project_dir: input.project_dir,
        ...(input.assistant !== undefined ? { assistant: input.assistant } : {}),
        ...(input.project_lead !== undefined ? { project_lead: input.project_lead } : {}),
        ...(input.multi_repo !== undefined ? { multi_repo: input.multi_repo } : {}),
        phase: 'accepted',
        snapshot,
      } : {}),
    };
    const previousStatus = session.status;
    Object.defineProperty(session.switches, input.switch_id, { value: sw, enumerable: true, writable: true, configurable: true });
    session.status = 'switching';
    invalidateManagedTurn(session, 'switch');
    try {
      await this.persistSessions();
    } catch (error) {
      delete session.switches[input.switch_id];
      if (snapshot.managed_turn) session.managed_turn = snapshot.managed_turn;
      if (session.status === 'switching' && !session.end_reason) session.status = previousStatus;
      throw error;
    }
    setImmediate(() => this.runSwitch(session, snapshot, input, dir).catch(error => this.log(error)));
    return { accepted: true, switch_id: input.switch_id, state: 'running' };
  }
  getSwitchStatus(name, id) {
    const session = this.managed(name);
    const sw = Object.hasOwn(session.switches || {}, id) ? session.switches[id] : null;
    if (!sw) throw Object.assign(new Error('unknown switch'), { status: 404 });
    if (this.protectedReadiness?.get(session) === id) return { switch_id: id, state: 'running' };
    if (sw.state === 'done') {
      return {
        switch_id: id,
        state: 'done',
        pane_generation: sw.pane_generation ?? session.pane_generation ?? 1,
        model: sw.model !== undefined ? sw.model : (session.model ?? null),
        effort: sw.effort !== undefined ? sw.effort : (session.effort ?? null),
        project_tools: sw.project_tools !== undefined ? sw.project_tools : (session.project_tools ?? null),
      };
    }
    if (sw.state === 'failed') return { switch_id: id, state: 'failed', error: sw.error || 'switch failed' };
    return { switch_id: id, state: 'running' };
  }
  async recoverProtectedSwitches() {
    const live = this.liveTmux();
    for (const session of Object.values(this.sessions)) {
      const running = Object.entries(session.switches || {}).find(([, sw]) => sw?.state === 'running' && sw.protected);
      if (!running) continue;
      const [id, sw] = running;
      const failBeforeRespawn = async (message) => {
        const switches = session.switches;
        for (const key of Object.keys(session)) delete session[key];
        Object.assign(session, sw.snapshot, { switches });
        switches[id].state = 'failed';
        switches[id].phase = 'failed';
        switches[id].error = message;
        delete switches[id].snapshot;
        await this.persistSessions();
        await this.emitEvent({ type: 'switch-failed', session: session.name, thread_id: session.thread_id, switch_id: id, error: message });
      };
      if (sw.phase === 'respawning') {
        const pidRes = this.tmux(['display-message', '-p', '-t', `=${session.name}:`, '#{pane_pid}']);
        const nowPid = pidRes.ok ? pidRes.stdout.trim() : '';
        const validPrePid = typeof sw.pre_respawn_pane_pid === 'string' && /^[1-9]\d*$/.test(sw.pre_respawn_pane_pid);
        const validNowPid = /^[1-9]\d*$/.test(nowPid);
        if (validPrePid && validNowPid && nowPid !== sw.pre_respawn_pane_pid) {
          session.status = 'starting';
          session.relaunched_at = sw.relaunched_at || new Date().toISOString();
          session.active_switch = id;
          session.pane_generation = sw.target_generation || ((sw.source_generation || 1) + 1);
          session.pane_started_ms = Date.now();
          if (sw.source_pane) session.previous_pane = sw.source_pane;
          session.model = sw.model ?? session.model ?? null;
          session.effort = sw.effort !== undefined ? sw.effort : (session.effort ?? null);
          delete session.protected_submit;
          delete session.protected_submits;
          sw.phase = 'respawned';
          await this.persistSessions();
          await this.checkReady(session);
          continue;
        }
        if (live && !live.has(session.name)) {
          await failBeforeRespawn('session is not running');
          continue;
        }
        if (!validPrePid || !validNowPid) {
          await failBeforeRespawn('tmux pane pid unavailable during switch recovery');
          continue;
        }
      }
      if (sw.phase === 'accepted' || sw.phase === 'prepared' || sw.phase === 'respawning') {
        if (live && !live.has(session.name)) {
          await failBeforeRespawn('session is not running');
          continue;
        }
        const switches = session.switches;
        for (const key of Object.keys(session)) delete session[key];
        Object.assign(session, sw.snapshot, { switches });
        session.status = 'switching';
        await this.persistSessions();
        setImmediate(() => this.runSwitch(session, sw.snapshot, { ...sw, switch_id: id }, sw.dir ?? null).catch(error => this.log(error)));
        continue;
      }
      if (sw.phase === 'respawned' || (session.status === 'starting' && session.active_switch === id)) {
        await this.checkReady(session);
      }
    }
  }
  async runSwitch(session, snapshot, input, dir) {
    const adapter = adapters[session.cli], name = session.name, id = input.switch_id;
    const sw = session.switches?.[id] || {};
    const resolvedModel = sw.model !== undefined ? sw.model : (input.model ?? null);
    const resolvedEffort = sw.effort !== undefined ? sw.effort : (Object.hasOwn(input, 'effort') ? input.effort : (session.effort ?? null));
    let rebuildInput;
    let respawned = false;
    try {
      if (dir) adapter.seed(dir, input.account.id);
      await adapter.prepare?.(dir);
      const source = await adapter.findTranscript(session, snapshot.account_dir);
      if (!source) throw new Error('conversation transcript not found');
      await this.copyTranscript(session, source);
      const oldRoot = snapshot.account_dir || adapter.usual(), newRoot = dir || adapter.usual();
      const relative = path.relative(oldRoot, source);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('invalid transcript path');
      const destination = path.join(newRoot, relative);
      await mkdir(path.dirname(destination));
      if (source !== destination) await fsp.copyFile(source, destination);
      const stat = await fsp.stat(destination);
      session.account = input.account.id; session.account_dir = dir;
      session.model = resolvedModel; session.effort = resolvedEffort;
      session.ready = false; session.source_transcript = destination;
      session.transcript_source = { ...(session.transcript_source || {}), path: destination, ino: stat.ino };
      const targetGeneration = sw.target_generation || ((snapshot.pane_generation || 1) + 1);
      session.pane_baseline = { generation: targetGeneration, offset: stat.size };
      delete session.last_reading;
      for (const suffix of ['', '.context']) await fsp.unlink(path.join(this.stateDir, 'statusline', name + suffix)).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (sw.protected) sw.phase = 'prepared';
      await this.persistSessions();
      const promptPath = path.join(this.stateDir, 'prompts', `${name}.md`);
      const rolePrompt = await fsp.readFile(promptPath, 'utf8');
      if (session.repos) {
        const group = input.multi_repo || session.multi_repo;
        rebuildInput = { ...session, multi_repo: { ...group, repos: group.repos.map(member => ({ ...member, default_branch: member.default_branch || session.repos[member.alias]?.default_branch })) } };
        const rebuilt = await this.createMultiWorktree(rebuildInput, name);
        session.repos = rebuilt.repos; session.primary_worktree = rebuilt.primary_worktree;
      }
      const launchInput = { ...session, pane_generation: targetGeneration, model: resolvedModel, effort: resolvedEffort, project: input.project, project_dir: session.assistant && input.assistant === true ? path.join(this.stateDir, 'assistant') : input.project_dir };
      const prepared = await this.prepareLaunch(launchInput, session, adapter, session.worktree, promptPath, rolePrompt, true);
      if (sw.protected) {
        await this.assertProtectedIdle(session, adapter);
        const pidRes = this.tmux(['display-message', '-p', '-t', `=${name}:`, '#{pane_pid}']);
        const prePid = pidRes.ok ? pidRes.stdout.trim() : '';
        if (!/^[1-9]\d*$/.test(prePid)) throw new Error('tmux pane pid unavailable');
        sw.pre_respawn_pane_pid = prePid;
        sw.phase = 'respawning';
        sw.relaunched_at = new Date().toISOString();
        await this.persistSessions();
      }
      const result = await commandAsync('tmux', ['respawn-pane', '-k', '-t', `=${name}:`, prepared.commandText]);
      if (!result.ok) throw new Error(result.stderr.trim() || 'tmux respawn failed');
      respawned = true;
      session.pane_generation = targetGeneration;
      session.pane_started_ms = Date.now();
      if (session.role === 'lead' && typeof adapter?.onTurnEnded === 'function') {
        session.previous_pane = sw.source_pane || paneSnapshot(snapshot, session.cli, defaultAccount(session.cli));
      }
      delete session.protected_submit;
      delete session.protected_submits;
      session.status = 'starting'; session.relaunched_at = sw.relaunched_at || new Date().toISOString(); session.active_switch = id;
      if (sw.protected) sw.phase = 'respawned';
      await this.persistSessions();
    } catch (error) {
      if (respawned) {
        if (sw.protected) sw.phase = 'respawning';
        this.log(error);
        return;
      }
      if (rebuildInput?._multiTransaction) await this.rollbackMulti(rebuildInput._multiTransaction);
      const switches = session.switches;
      for (const key of Object.keys(session)) delete session[key];
      Object.assign(session, snapshot, { switches });
      const cleanError = String(error.message || error).replace(/[\r\n]+/g, ' ');
      switches[id].state = 'failed';
      switches[id].error = cleanError;
      if (switches[id].protected) { switches[id].phase = 'failed'; delete switches[id].snapshot; }
      await this.persistSessions();
      await this.emitEvent({ type: 'switch-failed', session: name, thread_id: session.thread_id, switch_id: id, error: cleanError });
    }
  }
  async failedResume(session) {
    session.end_reason = 'switch-resume-failed';
    if (session.switches?.[session.active_switch]) {
      const sw = session.switches[session.active_switch];
      sw.state = 'failed';
      sw.error = 'switch resume failed';
      if (sw.protected) { sw.phase = 'failed'; delete sw.snapshot; }
    }
    delete session.active_switch;
    await this.stopFatal(session);
  }
  async prepareLaunch(input, session, adapter, worktree, promptPath, rolePrompt, resume) {
    const name = session.name;
    const workspace = worktree;
    worktree = session.primary_worktree || worktree;
    const { wsl, mount } = this.win?.detected || { wsl: false, mount: '/mnt' };
    const read = session.assistant || session.project_lead || session.project_lead_helper ? { mcp: null, warnings: [], hash: null, dropped: [] } : await readProjectMcp(worktree, { wsl, mount, kernel: !!this.win?.detected?.kernel });
    let { mcp } = read;
    const { warnings } = read;
    const tools = TOOL_ROLES.has(input.role) && !session.assistant && !session.project_lead && !session.project_lead_helper;
    const codexHome = adapter.sandboxed?.(session) ? (session.account_dir ? adapter.loginEnv(session.account_dir).CODEX_HOME : adapter.usual()) : null;
    const sandbox = tools && codexHome ? { cli: input.cli, codexHome } : undefined;
    const thread = tools && this.threadWorktree({ ...input, multi_repo: session.multi_repo, primary_worktree: session.primary_worktree }, workspace);
    let programs = [];
    if (thread && mcp && Object.keys(mcp.servers).length) programs = missingPrograms({ worktree, mcp, path: await this.tmuxPath(), wsl, mount });
    const context = { resume, wsl, mount, launchExtras: await adapters[input.cli].launchContext?.(this, input, session) || {} };
    const wrapFolderWindows = wsl && tools && !session.repos && connectors.manifest(input.cli).wrapProjectTools;
    const readyFile = path.join(this.stateDir, 'win-ready', name);
    let commonDir = worktree;
    if (wrapFolderWindows) { const common = await commandAsync('git', ['-C', worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir']); commonDir = common.ok && common.stdout.trim() || worktree; }
    let folder = [], scriptRows = [], validScripts = [], keyedLines = [], projectExtraServers = [], hasValidScript = false;
    if (tools) {
      if (!Object.hasOwn(session, 'shared_tools')) {
        const choice = input.shared_tools;
        session.shared_tools = { repo: choice?.repo || null, copy: null };
        if (choice) {
          if (await sharedTools.findSharedProject(choice.repo, [worktree])) session.shared_tools.own = true;
          else {
            const projectPath = await sharedTools.findSharedProject(choice.repo, choice.candidates);
            if (!projectPath) session.shared_tools.reason = "the shared tools project isn't added on this machine";
            else {
              const result = await sharedTools.refreshShared({ stateDir: this.stateDir, projectPath, deadlineMs: this.sharedToolsDeadlineMs || 20000 });
              session.shared_tools.copy = result.copy;
              if (result.error && !result.copy) session.shared_tools.reason = `shared tools couldn't be fetched: ${result.error}`;
              else if (result.error) console.error(`${name}: shared tools: ${result.error}`);
              const pins = new Set([...Object.values(this.sessions), ...(this.startingToolPins || [])].filter(s => !s.ended_at && !['ended', 'stopped', 'failed'].includes(s.status)).map(s => s.shared_tools?.copy).filter(Boolean));
              await sharedTools.cleanupCopies(this.stateDir, pins).catch(error => this.log(error));
            }
          }
        }
      }
      const pathText = await this.tmuxPath();
      const found = await folderTools.discover({ worktree, shared: session.shared_tools.copy, path: pathText });
      const skippedWindows = row => { folder.push({ names: [row.name], text: `tool ${row.name}: skipped in sandboxed Codex (Windows programs cannot run inside Codex's Linux sandbox; set Codex to unrestricted in Settings to use it)` }); };
      folder = [...found.problems];
      if (session.repos) for (const [alias, repo] of Object.entries(session.repos)) {
        if (repo.worktree === session.primary_worktree) continue;
        if (fs.existsSync(path.join(repo.worktree, '.mcp.json')) || fs.existsSync(path.join(repo.worktree, '.wheelchair', 'tools'))) folder.push({ names: [], text: `${alias}: secondary repo project tools are not loaded in multi-repo threads` });
      }
      if (session.shared_tools.reason) folder.push({ names: [], text: session.shared_tools.reason });
      for (const row of found.rows) row.key_store = folderTools.toolKeyStore(row, !!session.shared_tools.own);
      hasValidScript = found.rows.some(row => row.tool?.kind === 'script');
      validScripts = found.rows.filter(row => row.tool?.kind === 'script' && row.status !== 'hidden');
      const machineKeys = machineKeyedTools(session);
      if (adapter.shellToolsOnly?.(session) && !machineKeys) { const keyedNames = new Set(validScripts.filter(row => row.tool.keys.length).map(row => row.name)); folder = folder.filter(line => !(line.names.length === 1 && keyedNames.has(line.names[0]))); }
      const reason = adapter.keyedToolsReason?.(session) || null;
      if (adapter.shellToolsOnly?.(session) && !machineKeys) keyedLines = validScripts.filter(row => row.tool.keys.length).map(row => ({ names: [row.name], text: `tool ${row.name} needs keys, which ${reason}` }));
      scriptRows = [];
      for (let row of found.usable.filter(row => row.kind === 'script')) {
        if (wrapFolderWindows && folderTools.isWindowsExecutable(row, pathText, mount)) { if (adapter.sandboxed?.(session)) { skippedWindows(row); continue; } row = { ...row, windows: true }; }
        if (row.tool.keys.length && adapter.shellToolsOnly?.(session) && !machineKeys) continue;
        if (row.tool.keys.length) {
          try {
            const store = row.key_store === 'shared' ? await readSharedKeys(this.stateDir) : await readKeyStore(this.stateDir, await projectIdentity(worktree));
            const missing = row.tool.keys.filter(k => !Object.hasOwn(store.keys, k) || usableReason(store.keys[k]));
            if (missing.length) { (machineKeys ? keyedLines : folder).push({ names: [row.name], text: `${row.source === 'shared' ? 'shared tool' : 'tool'} ${row.name} needs ${missing.length === 1 ? 'key' : 'keys'} ${missing.join(', ')}, not set on this machine${machineKeys ? ' when this session started; set it and run again' : ''}` }); continue; }
          } catch (error) { folder.push({ names: [row.name], text: error.message }); continue; }
        }
        if (!(machineKeys && row.tool.keys.length)) scriptRows.push(row);
      }
      const servers = [];
      for (const row of found.usable.filter(row => row.kind === 'server').sort((a, b) => a.name.localeCompare(b.name))) {
        if (session.repos && (row.tool.windows || (wsl && require('./lib/win-engines').toolEngine(row.tool.start?.slice(1) || []) === 'godot'))) { folder.push({ names: [row.name], text: `tool ${row.name}: Windows tools are not supported on multi-repo threads yet` }); continue; }
        if (wrapFolderWindows && adapter.sandboxed?.(session) && folderTools.isWindowsExecutable(row, pathText, mount)) { skippedWindows(row); continue; }
        if (row.tool.keys.length && !adapter.shellToolsOnly?.(session)) {
          try {
            const store = row.key_store === 'shared' ? await readSharedKeys(this.stateDir) : await readKeyStore(this.stateDir, await projectIdentity(worktree));
            const missing = row.tool.keys.filter(k => !Object.hasOwn(store.keys, k) || usableReason(store.keys[k]));
            if (missing.length) { folder.push({ names: [row.name], text: `${row.source === 'shared' ? 'shared tool' : 'tool'} ${row.name} needs ${missing.length === 1 ? 'key' : 'keys'} ${missing.join(', ')}, not set on this machine` }); continue; }
          } catch (error) { folder.push({ names: [row.name], text: error.message }); continue; }
        }
        const options = { stateDir: this.stateDir, sandbox };
        if (this.win?.detected?.kernel && connectors.manifest(input.cli).wrapProjectTools && row.tool.transport === 'http' && row.tool.windows === true) {
          try { const target = windowsTarget({ type: 'http', url: row.tool.url }); if (!target) throw new Error('invalid Windows tool address'); const port = await this.win.forwards.get(target.port); options.urlOverride = rewriteUrl(row.tool.url, port); if (options.urlOverride === null) throw new Error('invalid Windows tool address'); }
          catch (error) { folder.push({ names: [row.name], text: `tool ${row.name}: couldn't reach Windows (${error.message || String(error)}); left out of this session` }); continue; }
        } else if (wrapFolderWindows && folderTools.isWindowsExecutable(row, pathText, mount)) {
          options.win = true; options.unity = require('./lib/win-engines').toolEngine(row.tool.start.slice(1)) === 'unity';
          if (folderTools.shouldWrapWindowsProxy(row, pathText, mount)) {
            options.winReadyFile = readyFile;
            if (!row.tool.keys.length) options.winListCache = path.join(this.stateDir, 'win-tool-lists', `${cacheKey(commonDir, row.name, { command: folderTools.resolveProgram(row.tool.start[0], row.dir, pathText) || row.tool.start[0], args: row.tool.start.slice(1) })}.json`);
          }
        }
        servers.push(folderTools.serverEntry(worktree, row, options));
      }
      const entries = [...(scriptRows.length ? [folderTools.bridgeEntry(worktree, scriptRows, { stateDir: this.stateDir, sandbox, ...(scriptRows.some(row => row.windows) ? { winReadyFile: readyFile } : {}) })] : []), ...servers];
      projectExtraServers = entries.filter(entry => {
        if (!mcp?.names.includes(entry.name)) return true;
        folder.push({ names: [entry.name], text: `tool ${entry.name}: hidden by the .mcp.json server of the same name` });
        return false;
      });
      context.extraServers = [...projectExtraServers];
      if (this.platform === 'linux') {
        if (mcp?.names.includes(privateSecret.PRIVATE_TOOLS_RESERVED)) {
          if (Object.hasOwn(mcp.servers, privateSecret.PRIVATE_TOOLS_RESERVED)) {
            const serversCopy = { ...mcp.servers };
            delete serversCopy[privateSecret.PRIVATE_TOOLS_RESERVED];
            mcp = { ...mcp, servers: serversCopy };
          }
          folder.push({ names: [privateSecret.PRIVATE_TOOLS_RESERVED], text: `${privateSecret.PRIVATE_TOOLS_RESERVED}: reserved for Wheelchair private tools; project declaration ignored` });
        }
        context.extraServers.push(privateSecret.privateToolsEntry({ socketPath: this.privateSecretSocket, sandbox }));
      }
    }
    const engines = Object.fromEntries(Object.entries(mcp?.servers || {}).map(([name, entry]) => [name, (entry.type === undefined || entry.type === 'stdio') && Array.isArray(entry.args) ? require('./lib/win-engines').toolEngine(entry.args) : null]));
    context.engines = engines;
    if (wsl && tools && mcp && !session.repos && connectors.manifest(input.cli).wrapProjectTools) {
      context.replaceEntries = wrapEntries({ servers: mcp.servers, wsl, mount, engines,
        readyFile: path.join(this.stateDir, 'win-ready', name),
        cacheFile: (n, e) => path.join(this.stateDir, 'win-tool-lists', `${cacheKey(commonDir, n, e)}.json`) });
    }
    if (this.win?.detected?.kernel && tools && !session.repos && connectors.manifest(input.cli).wrapProjectTools && mcp) {
      const names = (mcp.windows || []).filter(name => Object.hasOwn(mcp.servers, name));
      if (names.length) {
        // Marked HTTP tools; wrapEntries above only replaces stdio entries, so names never collide.
        context.replaceEntries ||= Object.create(null);
        await Promise.all(names.map(async name => {
          const entry = mcp.servers[name];
          try {
            const target = windowsTarget(entry);
            if (!target) throw new Error('invalid Windows tool address');
            const port = await this.win.forwards.get(target.port);
            const url = rewriteUrl(entry.url, port);
            if (url === null) throw new Error('invalid Windows tool address');
            Object.defineProperty(context.replaceEntries, name, { value: { ...entry, url }, enumerable: true, writable: true, configurable: true });
          } catch (error) {
            Object.defineProperty(context.replaceEntries, name, { value: null, enumerable: true, writable: true, configurable: true });
            console.error(`${session.name}: project tools: ${serverLabel(name)}: couldn't reach Windows (${error.message || String(error)}); left out of this session`);
          }
        }));
      }
    }
    if (tools && mcp && connectors.manifest(input.cli).wrapProjectTools) {
      for (const [name, entry] of Object.entries(mcp.servers)) {
        if (engines[name] !== 'godot') continue;
        context.replaceEntries ||= Object.create(null);
        context.replaceEntries[name] = { ...entry, command: process.execPath, args: require('./lib/win-tool-wrap').guardCommand(entry.command, entry.args).slice(1) };
      }
    }
    if (session.repos && mcp) {
      context.replaceEntries ||= Object.create(null);
      if (wsl) for (const [name, entry] of Object.entries(mcp.servers)) {
        if (engines[name] === 'godot') { context.replaceEntries[name] = null; folder.push({ names: [name], text: `${name}: Windows tools are not supported on multi-repo threads yet` }); }
      }
      for (const name of mcp.windows || []) { context.replaceEntries[name] = null; folder.push({ names: [name], text: `${name}: Windows tools are not supported on multi-repo threads yet` }); }
    }
    const built = this.commandFor(input, session, worktree, promptPath, rolePrompt, mcp, context);
    const loaded = (built.loaded || []).map(entry => ({ ...entry, engine: engines[entry.name] || projectExtraServers.find(extra => extra.name === entry.name)?.engine }));
    session.editor_tools = [...new Set(loaded.map(entry => entry.engine).filter(Boolean))];
    const windowsTools = loaded.some(entry => entry.windows);
    const wrappedTools = loaded.some(entry => entry.wrapped);
    if (TOOL_ROLES.has(input.role)) for (const warning of [...warnings, ...(built.warnings || [])]) console.error(`${session.name}: project tools: ${warning.text}`);
    if (tools) this.updateProjectTools(input, session, worktree, promptPath, rolePrompt, { ...read, mcp }, built, thread, programs, folder, projectExtraServers, keyedLines);
    adapters[input.cli].disableProjectServers?.(built, read.dropped);
    if (built.settingsPath) await atomicWrite(built.settingsPath, `${json(built.settings)}\n`);
    if (built.mcpConfig) {
      const file = built.mcpConfig.path;
      await mkdir(path.dirname(file));
      const temp = `${file}.${crypto.randomUUID()}.tmp`;
      try { await fsp.writeFile(temp, JSON.stringify(built.mcpConfig.data), { mode: 0o600 }); await fsp.rename(temp, file); }
      finally { await fsp.rm(temp, { force: true }); }
    }
    if (built.toolFiles) {
      const root = path.join(this.stateDir, 'agy-tools');
      for (const file of built.toolFiles.files) {
        const relative = path.relative(root, path.dirname(file.path));
        let dir = root;
        for (const part of ['', ...relative.split(path.sep)]) {
          if (part) dir = path.join(dir, part);
          await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
          await fsp.chmod(dir, 0o700);
        }
        const temp = `${file.path}.${crypto.randomUUID()}.tmp`;
        await fsp.writeFile(temp, file.text, { mode: 0o600 });
        await fsp.chmod(temp, 0o600);
        await fsp.rename(temp, file.path);
      }
      const now = new Date();
      await fsp.utimes(built.toolFiles.dir, now, now);
    }
    let wrapper = [];
    if (mcp && TOOL_ROLES.has(input.role) && connectors.manifest(input.cli).injectProjectKeys && Object.keys(keyReferences(mcp.rawServers).references).length) {
      try {
        const identity = await projectIdentity(worktree, commandAsync);
        const store = await readKeyStore(this.stateDir, identity);
        const { env, heldBack } = launchKeys(mcp.rawServers, store);
        if (heldBack.length) console.error(`${session.name}: project tools: held back ${heldBack.join(', ')}: also used in a command, args or URL`);
        if (Object.keys(env).length) {
          const envDir = path.join(this.stateDir, 'session-env');
          await mkdir(envDir);
          const file = path.join(envDir, `${name}.json`);
          await fsp.writeFile(file, JSON.stringify(env), { mode: 0o600 });
          await fsp.chmod(file, 0o600);
          wrapper = [process.execPath, path.join(__dirname, 'lib', 'env-launch.js'), file];
        }
      } catch (error) { console.error("the key store on this machine can't be read"); }
    }
    const sessionTmpDir = this.tmpCleanup.ensureSessionDir(session.name);
    const env = this.launchEnv(session, adapter, codexHome, sessionTmpDir, input.pane_generation);
    if (tools) {
      const started = Date.now();
      await this.win?.beforeLaunch(session, { windowsTools, wrappedTools });
      let timer;
      const remaining = Math.max(0, (this.win?.readyTimeoutMs ?? 45000) - (Date.now() - started));
      const extra = await Promise.race([
        this.win?.sessionEnv(session, { ...process.env, ...Object.fromEntries(env) }) || {},
        new Promise(resolve => { timer = setTimeout(() => resolve({}), remaining); })
      ]);
      clearTimeout(timer);
      env.push(...Object.entries(extra));
      const unityProject = fs.existsSync(path.join(worktree, 'ProjectSettings', 'ProjectVersion.txt'));
      let version;
      try { version = (await fsp.readFile(path.join(worktree, 'ProjectSettings', 'ProjectVersion.txt'), 'utf8')).match(/^m_EditorVersion:\s*(\S+)/m)?.[1]; } catch {}
      const unityExists = !!version && fs.existsSync(path.join(mount, 'c/Program Files/Unity/Hub/Editor', version, 'Editor/Unity.exe'));
      const lines = require('./lib/win-prompt').promptLines({ health: this.win?.bridgeHealth(), wsl, loaded, mcp, copy: extra.WHEELCHAIR_WINDOWS_PROJECT, cli: session.cli, codexMode: session.codex_mode, unityProject, role: input.role, root: ROOT, version, unityExists, worktree });
      if (!resume && hasValidScript && adapters[session.cli].shellToolsOnly?.(session)) lines.push(`Folder tools: this session can't call them through MCP. Run \`node ${ROOT}/viewer/app/wc.js tool list\` to see them and \`node ${ROOT}/viewer/app/wc.js tool run <name> --input '<json>'\` to run a script tool; give that shell command a timeout longer than the tool's timeout_seconds (default 120 s).${machineKeyedTools(session) ? ' `wc.js tool run` runs tools that need keys on the machine with their keys; their key values never appear in the result.' : validScripts.some(row => row.tool.keys.length) && adapter.keyedToolsReason?.(session) ? ` Tools that need keys aren't available in this session (${adapter.keyedToolsReason(session)}).` : ''}`);
      if (!resume && lines.length) await atomicWrite(promptPath, rolePrompt + "\n\n" + lines.join("\n"));
    }
    env.splice(adapter.sessionNameEnv ? 3 : 2, 0, ['WHEELCHAIR_SESSION_TOKEN', session.token]);
    const commandText = ['env', ...env.map(([key, value]) => `${key}=${value}`), ...Object.entries(built.env || {}).map(([key, value]) => `${key}=${value}`), ...wrapper, ...built.argv].map(shellQuote).join(' ');
    const redactions = new Set(built.redactions || []);
    session.command = built.argv.map((arg, index) => redactions.has(index) ? `${arg.slice(0, arg.indexOf('=') + 1)}<redacted>` : arg);
    session.pending_initial = resume || input.idle_start === true ? '' : adapter.firstMessage(input, promptPath, name);
    if (built.hook_transport) session.hook_transport = built.hook_transport;
    else delete session.hook_transport;
    if (!resume && session.hook_transport === 'structured-stop') {
      const prefix = `[wc:role] Role: ${input.role}\nRead ${promptPath} before responding:`;
      if (adapter.firstMessage(input, promptPath, name).startsWith(prefix)) session.startup_role_marker = prefix;
    }
    return { commandText, windowsTools };
  }
  readyText(session, pane) {
    return adapters[session.cli]?.readyText(session, pane) || false;
  }

  async emitEvent(event, { defer = false } = {}) {
    const spool = await this.spool('events', event, { durable: defer });
    // The hub can still hold the thread lock while waiting for the launch.
    // Commit readiness locally before replying, then let the spool deliver it.
    if (defer) setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    else await this.drainSpool('events');
    return spool;
  }
  async fatalKimi(session, reason) {
    if (!session.end_reason) { session.end_reason = reason; this.copyHashes?.delete(session.name); await this.persistSessions(); }
    return this.stopFatal(session);
  }
  async removeMcpConfig(name) {
    if (!this.stateDir) return;
    try { await fsp.rm(path.join(this.stateDir, 'settings', `${name}.mcp.json`), { force: true }); }
    catch (error) { this.log(error); }
  }
  abortToolRuns(name) { for (const controller of this.toolRuns?.get(name) || []) controller.abort(); }
  async dismissSafeOverlay(session, target = session?.name) {
    const adapter = session && adapters[session.cli];
    if (typeof adapter?.dismissOverlayKeys !== 'function') return false;
    if (this.typing?.isActive?.(session)) return false;
    const readPane = () => this.pane(session.name, false, 0, target);
    const pane = readPane();
    const keys = typeof pane === 'string' ? adapter.dismissOverlayKeys(session, pane) : null;
    if (!Array.isArray(keys) || !keys.length) return false;
    this.typing?.assertUnattended?.(session);
    for (const key of keys) {
      if (!this.tmux(['send-keys', '-t', target, key]).ok) return false;
    }
    const timeoutMs = Math.min(1000, this.pasteLandTimeoutMs ?? 1000);
    const pollMs = this.pastePollMs ?? 100;
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const nextPane = readPane();
      if (typeof nextPane !== 'string' || !adapter.dismissOverlayKeys(session, nextPane)) break;
      if (Date.now() >= deadline || pollMs <= 0) break;
      await new Promise(resolve => setTimeout(resolve, Math.min(pollMs, Math.max(1, deadline - Date.now()))));
    }
    return true;
  }
  clearSubmitState(name) {
    this.stopCompactionWatcher(name);
    this.legacySubmitClaims?.delete(name);
    for (const state of [this.submitting, this.idleSince, this.activity, this.pendingPastes, this.pendingPasteMeta, this.readyChecks, this.acceptedSubmits, this.pendingConsultations]) state?.delete(name);
  }
  confirmLegacyHelperStop(session) {
    this.tmux(['kill-session', '-t', `=${session.name}`]);
    const live = this.liveTmux();
    if (live && !live.has(session.name)) return null;
    return {
      pending: true, state: live ? 'running' : 'unknown',
      name: session.name, thread_id: session.thread_id,
      session_instance: session.session_instance, pane_generation: session.pane_generation || 1,
      ...(session.end_reason ? { end_reason: session.end_reason } : {}),
    };
  }
  async stopFatal(session, { exitConfirmed = false } = {}) {
    const verifyHelper = session.role !== 'lead' && session.transport !== 'native';
    if (verifyHelper && !exitConfirmed) {
      const pending = this.confirmLegacyHelperStop(session);
      if (pending) return pending;
    }
    if (this.hasMessageStart(session)) await this.messageStartController().stop(session.session_instance).catch(error => this.log(error.message));
    this.clearSubmitState(session.name);
    this.abortToolRuns(session.name);
    await this.removeMcpConfig(session.name);
    this.win?.onStop(session);
    if (!verifyHelper) {
      this.tmux(['kill-session', '-t', `=${session.name}`]);
      const live = this.liveTmux();
      if (!live || live.has(session.name)) return { pending: true, end_reason: session.end_reason };
    }
    await this.retainLegacySubmitsOnStop(session);
    session.status = 'stopped'; session.prompt_open = false; session.stopped_at = new Date().toISOString();
    if (session.compacting) await this.finishCompaction(session, false, 'session ended during compaction', { wait: false });
    await this.persistSessions();
    if (planning.isPlanning(session)) await this.removePlanningCheckout(session.name);
    else if (session.role === 'verifier' && session.created_worktree) await this.retireVerifierCheckout(session);
    return { ok: true, end_reason: session.end_reason };
  }
  // The thread an aside start belongs to: the hub's `thread_id`, else the checkout it runs in
  // (a session worktree or the thread's handoff checkout). Both must agree when both are known.
  asideScope(input) {
    if (!input || typeof input !== 'object') return null;
    const given = typeof input.thread_id === 'string' && input.thread_id ? input.thread_id : null;
    let derived = null;
    if (typeof input.cwd === 'string' && path.isAbsolute(input.cwd)) {
      const cwd = path.resolve(input.cwd);
      const inside = root => typeof root === 'string' && root && (cwd === path.resolve(root) || cwd.startsWith(path.resolve(root) + path.sep));
      for (const session of Object.values(this.sessions)) {
        if (session.thread_id && [session.worktree, ...Object.values(session.repos || {}).map(member => member.worktree)].some(inside)) { derived = session.thread_id; break; }
      }
      if (!derived) {
        const rest = path.relative(path.join(this.stateDir, 'worktrees'), cwd).split(path.sep);
        if (rest.length >= 3 && rest[1] === 'wc' && !rest[0].startsWith('..') && /^[A-Za-z0-9._-]+$/.test(rest[2])) derived = rest[2];
      }
    }
    if (given && derived && given !== derived) throw Object.assign(new Error('thread_id does not match the turn\'s checkout'), { status: 400 });
    return given || derived;
  }
  archiveFenced(id) { return Boolean(this.archiveConfirmed?.fenced(id)); }
  adapterFor(cli) { return adapters[cli] || null; }
  async bindTranscript(session) { return adapters[session.cli].bindTranscript.call(this, session); }
  async spoolWaiting(session) { return adapters[session.cli].spoolWaiting.call(this, session); }
  // One invocation per timer. A slow scan must not accumulate queued passes.
  periodic(task, interval) {
    let running = false;
    return setInterval(async () => {
      if (running) return;
      running = true;
      try { await task(); } catch (error) { this.log(error); }
      finally { running = false; }
    }, interval);
  }
  async reconcileLostWorkers(live) {
    if (!live) return;
    // Comparison recovery owns its original report through the last Stop.
    // Pane disappearance alone must not retire that delivery.
    const eligible = s => s.transport !== 'native' && !s.comparison_build && !s.comparison_report
      && !s.comparison_launch && s.role && s.role !== 'lead' && !s.name.startsWith('wc-login-')
      && s.status === 'ready' && !s.end_reason && !s.active_switch && !isSessionEnrolled(s)
      && !this.startingNames?.has(s.name) && !this.submitting?.has(s.name);
    for (const s of Object.values(this.sessions)) {
      // A busy session gets another chance on the next scan. Do not queue
      // cleanup behind an in-flight submission or hook on an unrelated pass.
      if (!eligible(s) || live.has(s.name) || this.submitQueues?.has(s.name) || this.hookLocks?.has(s.name)) continue;
      const generation = s.pane_generation;
      await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
        if (this.sessions[s.name] !== s || s.pane_generation !== generation || !eligible(s)) return;
        const fresh = this.liveTmux();
        if (!fresh || fresh.has(s.name)) return;
        if (this.hasMessageStart(s)) await this.messageStartController().stop(s.session_instance);
        await this.finalizeConfirmedStop(s, { lockHeld: true });
      })).catch(error => this.log(error));
    }
  }
  async pollTurns() {
    for (const session of Object.values(this.sessions)) if (connectors.manifest(session.cli)?.stopWhenEnded && session.end_reason && session.status !== 'stopped') await this.stopFatal(session);
    for (const manifest of connectors.list()) if (adapters[manifest.cli].turnPoller) await adapters[manifest.cli].turnPoller.call(this, manifest.cli);
  }
  async pollSteps(live = this.liveTmux()) {
    if (!live) return;
    await Promise.all(Object.values(this.sessions).filter(s => connectors.manifest(s.cli)?.capabilities.steps && s.status !== 'switching' && adapters[s.cli].stepsReady(s) && live.has(s.name)).map(s => this.readSteps(s)));
  }
  async pollInternalAgents(live = this.liveTmux()) {
    if (!live || this.internalAgentPolling) return;
    this.internalAgentPolling = true;
    try {
      for (const [name, watcher] of this.internalAgentWatchers) {
        if (live.has(name)) continue;
        this.internalAgentWatchers.delete(name);
        await closeDiscovery(watcher);
      }
      let changed = false;
      let spooled = false;
      for (const session of Object.values(this.sessions)) {
        const sourceFor = adapters[session.cli]?.internalAgentSource;
        if (!sourceFor || !session.token || session.status === 'switching' || !live.has(session.name)) continue;
        const source = sourceFor(session);
        if (!source && !session.internal_agent_files) continue;
        const watcher = this.internalAgentWatchers.get(session.name) || {};
        this.internalAgentWatchers.set(session.name, watcher);
        const previous = session.internal_agent_files;
        try {
          const next = await pollInternalAgentSource(source, previous, watcher, async payload => {
            await this.spool('events', { type: 'internal_agent', payload, session: session.name, thread_id: session.thread_id, prepared: true });
            spooled = true;
          });
          if (next !== previous) { session.internal_agent_files = next; changed = true; }
        } catch (error) { this.log(error); }
      }
      if (changed) await this.persistSessions();
      if (spooled) await this.drainSpool('events');
    } finally {
      this.internalAgentPolling = false;
    }
  }
  async readSteps(session, { spoolOnly = false, flush = false, deferPersist = false, sourceEnd = null } = {}) {
    const previous = this.stepReads.get(session.name) || Promise.resolve();
    const reading = previous.catch(() => {}).then(async () => {
      if (!adapters[session.cli].stepsReady(session)) return;
      const file = session.source_transcript || await adapters[session.cli].findTranscript(session, session.account_dir);
      if (!file) return;
      session.source_transcript = file;
      let handle;
      try {
        handle = await fsp.open(file, 'r');
      } catch (error) { if (error.code === 'ENOENT') return; throw error; }
      try {
        const fileSize = (await handle.stat()).size;
        const size = sourceEnd === null ? fileSize : Math.min(fileSize, sourceEnd);
        let start = session.steps_offset || 0;
        if (fileSize < start) { start = 0; session.steps_offset = 0; session.steps_state = {}; }
        while (start < size) {
          const length = Math.min(size - start, this.codexStepChunkSize);
          const data = Buffer.alloc(length);
          const { bytesRead } = await handle.read(data, 0, length, start);
          if (!bytesRead) break;
          const end = data.subarray(0, bytesRead).lastIndexOf(10);
          const state = JSON.parse(JSON.stringify(session.steps_state || {}));
          if (end < 0) {
            if (bytesRead === this.codexStepChunkSize) {
              session.steps_offset = start + bytesRead;
              if (!deferPersist) await this.persistSessions();
            } else break; // Leave an incomplete trailing line for the next read.
          } else {
            const complete = data.subarray(0, end + 1);
            const events = adapters[session.cli].readSteps(state, complete.toString('utf8').split('\n'), { cwd: session.worktree });
            for (const event of events) await this.spool('events', { ...event, session: session.name, thread_id: session.thread_id, prepared: true });
            session.steps_offset = start + end + 1; session.steps_state = state;
            if (!deferPersist) await this.persistSessions();
          }
          start = session.steps_offset;
          if (!flush) break;
        }
      } finally { await handle.close(); }
    });
    this.stepReads.set(session.name, reading);
    try { await reading; } finally { if (this.stepReads.get(session.name) === reading) this.stepReads.delete(session.name); }
    if (!spoolOnly) await this.drainSpool('events');
  }
  async checkReady(session, { deferReady = false } = {}) {
    if (!this.hasManagedLaunch(session)) return false;
    this.readyChecks ||= new Set();
    if (this.readyChecks.has(session.name)) return false;
    this.readyChecks.add(session.name);
    try {
    if (session.comparison_launch === 'starting' && !this.startingNames.has(session.name)) {
      this.confirmComparisonLaunch(session);
      await this.persistSessions();
    }
    if (planning.isPlanning(session) && this.isRetiredStart(session.name, session.thread_id, session.attempt_id)) {
      this.tmux(['kill-session', '-t', `=${session.name}`]);
      return false;
    }
    if (session.restart_attempt && (this.isRetiredStart(session.name, session.thread_id, session.restart_attempt) || this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.aborted)) {
      this.tmux(['kill-session', '-t', `=${session.name}`]);
      return false;
    }
    if (session.status === 'ready') return true;
    if (session.status === 'switching') return false;
    let pane;
    try { pane = this.pane(session.name); } catch { const live = this.liveTmux(); if (session.active_switch && ((live && !live.has(session.name)) || Date.now() - new Date(session.relaunched_at).getTime() >= 30_000)) await this.failedResume(session); else if (live && !live.has(session.name)) await this.checkStartupExit(session); return false; }
    if (session.active_switch && Date.now() - new Date(session.relaunched_at).getTime() >= 30_000) { await this.failedResume(session); return false; }
    if (this.archiveFenced(session.thread_id)) return false;
    const prompt = adapters[session.cli]?.answerPrompts(session, pane);
    // Someone typing in the terminal owns it. Startup keys and the first message wait.
    if ((prompt || session.pending_initial) && (this.typing?.isActive(session) || this.typing?.hasPendingAcquire?.(session))) return false;
    if (prompt) {
      // A slow screen can still show the old choice. Moving again too soon would
      // leave a queued move to change the choice after it has been read.
      if (prompt.step === 'trust-select') {
        this.trustMoves ||= new WeakMap();
        if (Date.now() - (this.trustMoves.get(session) ?? -Infinity) < (this.trustMoveRetryMs ?? 3000)) return false;
        this.trustMoves.set(session, Date.now());
      }
      for (const key of prompt.keys) this.tmux(['send-keys', '-t', session.name, key]);
      if (prompt.step === 'trust') { session.trust_answered = true; await this.persistSessions(); }
      return false;
    }
    if (this.readyText(session, pane) || (session.pending_initial && this.pendingPastes?.get(session.name) === session.pending_initial)) {
      let submitted = true;
      if (session.pending_initial) {
        try { await this.submit(session.name, session.pending_initial, { allowStarting: true }); session.pending_initial = ''; }
        catch (error) { this.log(error); submitted = false; }
      }
      if (this.archiveFenced(session.thread_id)) return false;
      if (submitted) {
        const previousStatus = session.status;
        const previousReadyAt = session.ready_at;
        const switchId = session.active_switch || null;
        const previousSwitch = switchId ? session.switches?.[switchId] : null;
        const sw = previousSwitch?.protected ? { ...previousSwitch } : previousSwitch;
        if (sw?.protected) {
          // Keep lookups and submissions behind the same write as the ready event.
          this.protectedReadiness ||= new WeakMap();
          this.protectedReadiness.set(session, switchId);
          session.switches[switchId] = sw;
        }
        session.status = 'ready'; session.ready_at = new Date().toISOString();
        if (sw) {
          sw.state = 'done';
          sw.pane_generation = session.pane_generation || 1;
          sw.model = session.model !== undefined ? session.model : (sw.model ?? null);
          sw.effort = session.effort !== undefined ? session.effort : (sw.effort ?? null);
          sw.project_tools = session.project_tools ?? null;
          if (sw.protected) { sw.phase = 'ready'; delete sw.snapshot; }
        }
        if (switchId) delete session.active_switch;
        try {
          await this.persistSessions();
        } catch (error) {
          if (sw?.protected) {
            session.switches[switchId] = previousSwitch;
            if (!session.end_reason && session.status === 'ready') {
              session.status = previousStatus;
              session.ready_at = previousReadyAt;
              session.active_switch = switchId;
            }
          }
          throw error;
        } finally {
          if (sw?.protected) this.protectedReadiness.delete(session);
        }
        if (session.restart_attempt && (this.isRetiredStart(session.name, session.thread_id, session.restart_attempt) || this.successionAttempts?.get(`${session.thread_id}\0${session.restart_attempt}`)?.aborted)) {
          this.tmux(['kill-session', '-t', `=${session.name}`]);
          return false;
        }
        if (this.archiveFenced(session.thread_id)) return false;
        await this.emitEvent({
          type: 'ready',
          session: session.name,
          thread_id: session.thread_id,
          pane_generation: session.pane_generation || 1,
          ...(session.restart_attempt ? { restart_attempt: session.restart_attempt } : {}),
          ...(session.idle_start ? { idle_start: true } : {}),
          ...(session.hook_transport ? { hook_transport: session.hook_transport } : {}),
          ...(session.relaunched_at ? { project_tools: session.project_tools, created_at: session.created_at } : {}),
          ...(switchId ? { switch_id: switchId, model: session.model ?? null, effort: session.effort ?? null } : {}),
        }, { defer: deferReady && !switchId });
        return true;
      }
    }
    const age = Date.now() - new Date(session.relaunched_at || session.created_at).getTime();
    if (age >= 30_000 && session.active_switch) { await this.failedResume(session); return false; }
    const pendingMeta = this.pendingPasteMeta?.get(session.name);
    const pendingGraceActive = Boolean(
      session.pending_initial &&
      pendingMeta?.text === session.pending_initial &&
      (Date.now() - pendingMeta.firstUnconfirmedAt) < (this.pendingPasteStuckGraceMs ?? 120_000) &&
      (this.pendingPastes?.get(session.name) === session.pending_initial || pendingMeta.awaitingRepaste)
    ) || Boolean(
      !pendingMeta && session.pending_initial && this.pendingPastes?.get(session.name) === session.pending_initial
    );
    if (age >= 30_000 && session.status !== 'stuck' && !pendingGraceActive) {
      session.status = 'stuck'; await this.persistSessions();
      await this.emitEvent({ type: 'stuck', session: session.name, thread_id: session.thread_id, ...(adapters[session.cli]?.failureNote?.(session) ? { note: adapters[session.cli].failureNote(session) } : {}) });
    }
    return false;
    } finally { this.readyChecks.delete(session.name); }
  }
  // Only a session still coming up (or stuck coming up) is watched: a stopped one shutting down
  // never shows the ready screen and would otherwise be reported stuck.
  async pollReadiness() {
    const watched = Object.values(this.sessions).filter(s => s.transport !== 'native');
    const samples = Promise.all(watched.map(s => this.readActivitySample(s)));
    // A previous pass can be waiting on a submission's lock. Keep observing
    // panes, while allowing only one pass to do lock-taking readiness work.
    if (this.readinessPending) { await samples; return; }
    this.readinessPending = true;
    try {
      const [observations] = await Promise.all([samples, this.pollTerminalReadiness(watched)]);
      await Promise.all(observations.map(sample => this.finishActivitySample(sample)));
    } finally {
      this.readinessPending = false;
    }
  }
  async pollTerminalReadiness(watched) {
    this.idleSince ||= new Map();
    await this.sampleMessageStarts();
    // A receipt can observe a finished transcript before the hub receives its completion.
    const mayNeedCompletion = s => s.turn_active || (isSessionEnrolled(s) &&
      Object.values(s.lead_input.receipts || {}).some(r => r?.disposition === 'accepted' && !r.completion && !r.no_completion_due));
    await Promise.all([
      ...watched.filter(s => adapters[s.cli]?.idleTurnState).map(async s => {
        if (s.status !== 'ready' || s.compacting || s.prompt_open || s.end_reason || this.submitting?.has(s.name) || !mayNeedCompletion(s)) { this.idleSince.delete(s.name); return; }
        let check;
        try { check = await adapters[s.cli].idleTurnState(s, this.pane(s.name)); } catch { this.idleSince.delete(s.name); return; }
        if (check?.state !== 'idle-finished' || !check.event || (!s.turn_active && !check.event.turn_id)) { this.idleSince.delete(s.name); return; }
        const enrolled = isSessionEnrolled(s);
        const activeTurnId = enrolled ? s.lead_input?.active_turn_id ?? null : null;
        const turnId = check.event.turn_id ?? activeTurnId;
        const tx = check.event.source_evidence?.transcript;
        const checkpoint = tx ? `${tx.dev}:${tx.ino}:${tx.last_user_offset}:${tx.complete_offset}` : null;
        const paneGeneration = s.pane_generation;
        const now = Date.now();
        const idle = this.idleSince.get(s.name);
        if (!idle || idle.enrolled !== enrolled || idle.turnId !== turnId || idle.paneGeneration !== paneGeneration || idle.checkpoint !== checkpoint) {
          this.idleSince.set(s.name, { at: now, enrolled, turnId, paneGeneration, checkpoint });
        } else if (now - idle.at >= (this.idleTurnGraceMs ?? 20_000)) {
          this.idleSince.delete(s.name);
          if (enrolled) {
            await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
              const cur = this.sessions[s.name];
              if (cur !== s || !isSessionEnrolled(cur) || !mayNeedCompletion(cur) || cur.status !== 'ready' || cur.end_reason || cur.compacting || cur.prompt_open || this.submitting?.has(cur.name)) return;
              if ((cur.lead_input?.active_turn_id ?? null) !== activeTurnId || cur.pane_generation !== paneGeneration) return;
              const adapter = adapters[cur.cli];
              await this.prepareOfflineHooksForSession(s.name);
              await leadInput.revisitPendingCandidates(this, cur, { adapter });
              if (leadInput.hasApplicablePendingCandidate(cur, turnId) || leadInput.preparedGenuineCompletion(cur, turnId)) return;
              let fresh;
              try { fresh = await adapter.idleTurnState(cur, this.pane(cur.name)); } catch { return; }
              if (fresh?.state !== 'idle-finished' || !fresh.event || (!cur.turn_active && !fresh.event.turn_id) ||
                  (fresh.event.turn_id ?? activeTurnId) !== turnId) return;
              const freshTx = fresh.event.source_evidence?.transcript;
              if (checkpoint !== (freshTx ? `${freshTx.dev}:${freshTx.ino}:${freshTx.last_user_offset}:${freshTx.complete_offset}` : null)) return;
              const sourceEvidence = fresh.event.source_evidence || await this.buildImplicitSourceEvidence(cur, turnId, adapter);
              const result = await this.hook(s.name, { ...fresh.event, turn_id: turnId, source_evidence: sourceEvidence }, { spooled: true, lockHeld: true });
              if (result?.ok && result.event) await this.spool('events', result.event);
            }));
          } else if (s.turn_active) {
            s.turn_active = false;
            await this.hook(s.name, check.event);
          }
        }
      }),
      ...watched.filter(s => s.status === 'starting' || s.status === 'stuck').map(s => this.checkReady(s)),
      ...watched.filter(s => isSessionEnrolled(s) && s.status === 'ready').map(async s => {
        await this.leadTerminal.observePane(s.name);
        if (s.lead_terminal?.active_interrupt && ['sent', 'persisted'].includes(s.lead_terminal.active_interrupt.status)) {
          await this.reconcileEnrolledInterrupt(s.name);
        }
        if (Object.keys(s.lead_input?.pending_candidates || {}).length > 0) {
          await leadInput.refreshPendingInitializeReceipt(this, s.name, { adapters, defaultAccount });
          await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
            const cur = this.sessions[s.name];
            if (!cur?.lead_input) return;
            await leadInput.revisitPendingCandidates(this, cur, { adapter: adapters[cur.cli] });
          }));
        }
      }),
      ...watched.filter(s => !isSessionEnrolled(s) && s.prompt_open && s.status === 'ready').map(s => this.checkPrompt(s)),
      ...watched.filter(s => !isSessionEnrolled(s) && s.status === 'ready' && !s.prompt_open && adapters[s.cli]?.promptText).map(async s => {
        let pane; try { pane = this.pane(s.name); } catch { return; }
        if (adapters[s.cli].promptText(pane)) await this.hook(s.name, { type: 'prompt', notification_type: 'permission_prompt' });
      }),
      this.reconcileLostLeadPanes(),
    ]);
  }
  async readActivitySample(current) {
    const { name } = current;
    const generation = current.pane_generation;
    const ready = () => this.sessions[name] === current && current.pane_generation === generation
      && current.status === 'ready' && !current.end_reason && current.transport !== 'native';
    const canVerdict = () => ready() && !current.compacting && !this.submitting?.has(name);
    const now = Date.now();
    if (!ready() || !this.activity.due(current, now)) return null;
    const adapter = adapters[current.cli];
    let pane = null; try { pane = this.pane(name); } catch {}
    const idleEligible = canVerdict();
    const sample = await this.activity.observe(current, adapter, pane, now, ready);
    return sample && idleEligible && canVerdict() ? { current, generation, canVerdict, adapter, pane, sample } : null;
  }
  async sampleActivity(session) {
    await this.finishActivitySample(await this.readActivitySample(session));
  }
  async finishActivitySample(observation) {
    if (!observation) return;
    const { current, generation, canVerdict, adapter, pane, sample } = observation;
    const stillValid = () => canVerdict() && this.activity.validSample(sample);
    if (!stillValid()) return;
    await this.withSessionLock(current.name, () => this.withHookLock(current.name, async () => {
      if (!stillValid()) return;
      const result = this.activity.verdict(sample);
      if (!result) return;
      let freshPane = null; try { freshPane = this.pane(current.name); } catch { this.activity.paneUnavailable(current); }
      if (freshPane?.replace(/\d+/g, '#') !== pane?.replace(/\d+/g, '#')) { this.activity.input(current.name); return; }
      if (!stillValid()) return;
      if (result.reason === 'model_picker') {
        if (await this.dismissSafeOverlay(current) || !stillValid()) return;
      }
      if (!result.reason && isSessionEnrolled(current)) {
        await this.prepareOfflineHooksForSession(current.name);
        if (!stillValid()) return;
        await leadInput.revisitPendingCandidates(this, current, { adapter });
        if (!stillValid()) return;
        for (const receipt of Object.values(current.lead_input?.receipts || {})) {
          if (receipt?.disposition !== 'accepted' || receipt.completion || receipt.no_completion_due || receipt.turn_id === null || receipt.turn_id === undefined) continue;
          const turnId = receipt.turn_id;
          if (leadInput.hasApplicablePendingCandidate(current, turnId) || leadInput.preparedGenuineCompletion(current, turnId)) continue;
          const sourceEvidence = await this.buildImplicitSourceEvidence(current, turnId, adapter);
          if (!stillValid()) return;
          const completionEvent = {
            type: 'turn-ended',
            turn_id: turnId,
            source_id: `idle-backstop:${receipt.id}`,
            implicit: true,
            ...(sourceEvidence.provider_ids.conversation_id ? { conversation_id: sourceEvidence.provider_ids.conversation_id } : {}),
            source_evidence: sourceEvidence,
          };
          const completion = await this.hook(current.name, completionEvent, { spooled: true, lockHeld: true, stableIdleTurnId: turnId });
          if (completion?.ok && completion.event) await this.spool('events', completion.event);
        }
      }
      if (!stillValid()) return;
      const first = result.state.lastVerdict === null;
      const contextTokens = result.reason ? null : adapter?.contextTokens?.(current);
      await this.spool('events', {
        type: result.reason ? 'idle-blocked' : 'idle',
        session: current.name,
        thread_id: current.thread_id,
        pane_generation: generation || 1,
        idle_since: new Date(result.idleSince).toISOString(),
        sampled_at: new Date(result.now).toISOString(),
        ...(Number.isInteger(contextTokens) ? { context_tokens: contextTokens } : {}),
        ...(result.reason ? { reason: result.reason } : {}),
        prepared: true,
      });
      this.activity.commit(result);
      if (first && stillValid()) { current.turn_active = false; current.idle_backstop = { at: result.now, submitted_since: false }; }
    }));
  }
  async buildImplicitSourceEvidence(session, turnId, adapter) {
    let transcriptPath = session.source_transcript;
    if (!transcriptPath) {
      try { transcriptPath = await adapter?.findTranscript?.(session, session.account_dir); } catch {}
    }
    let transcriptMeta = null;
    if (transcriptPath) {
      let file;
      try {
        file = await fsp.open(transcriptPath, 'r');
        const stat = await file.stat();
        if (stat.isFile()) {
          // A single unfinished JSONL row can span many blocks. Scan backwards
          // from the same inode we statted, keeping only one block in memory.
          const block = Buffer.allocUnsafe(Math.min(stat.size, 64 * 1024));
          let completeOffset = 0;
          for (let end = stat.size; end > 0;) {
            const start = Math.max(0, end - block.length);
            const { bytesRead } = await file.read(block, 0, end - start, start);
            if (bytesRead !== end - start) throw new Error('transcript changed during read');
            const newline = block.subarray(0, bytesRead).lastIndexOf(0x0a);
            if (newline >= 0) { completeOffset = start + newline + 1; break; }
            end = start;
          }
          const matchingRec = Object.values(session.lead_input?.receipts || {}).find(
            r => r && (turnId ? String(r.turn_id) === String(turnId) : (r.disposition === 'accepted' && r.turn_state !== 'ended'))
          );
          transcriptMeta = {
            path: transcriptPath,
            dev: stat.dev,
            ino: stat.ino,
            complete_offset: completeOffset,
            ...(Number.isInteger(matchingRec?.transcript_record?.offset) ? { last_user_offset: matchingRec.transcript_record.offset } : {}),
            ...(matchingRec?.transcript_record?.uuid ? { last_user_uuid: matchingRec.transcript_record.uuid } : {}),
          };
        }
      } catch {} finally { await file?.close().catch(() => {}); }
    }
    return {
      observed_at: new Date().toISOString(),
      provider: session.cli,
      session: session.name,
      session_instance: session.session_instance,
      account: session.account || defaultAccount(session.cli),
      pane_generation: session.pane_generation || 1,
      provider_ids: {
        ...(session.cli_session_id ? { cli_session_id: session.cli_session_id } : {}),
        ...(session.agy_conversation_id ? { conversation_id: session.agy_conversation_id } : {}),
        ...(turnId ? { turn_id: turnId } : {}),
      },
      ...(transcriptMeta ? { transcript: transcriptMeta } : {}),
    };
  }
  async reconcileEnrolledInterrupt(name) {
    let implicitToEmit = null;
    await this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const current = this.sessions[name];
      const intent = current?.lead_terminal?.active_interrupt;
      if (!current || !intent || !['sent', 'persisted'].includes(intent.status)) return;
      const adapter = adapters[current.cli];
      const sourceEvidence = await this.buildImplicitSourceEvidence(current, intent.turn_id, adapter);
      await this.prepareOfflineHooksForSession(name);
      await leadInput.revisitPendingCandidates(this, current, { adapter });
      if (!['sent', 'persisted'].includes(intent.status)) return;
      if (leadInput.hasApplicablePendingCandidate(current, intent.turn_id)) return;
      const genuine = leadInput.preparedGenuineCompletion(current, intent.turn_id);
      if (genuine) {
        await this.leadTerminal.reconcileInterruptionLocked(current, { kind: 'provider_interrupted', turn_id: intent.turn_id });
        return;
      }
      let pane = null;
      try { pane = this.pane(name); } catch {}
      if (typeof adapter?.leadInputTurn === 'function' && pane !== null) {
        const turn = await adapter.leadInputTurn(current, pane, { ...leadInput.buildAdapterState(current.lead_input || {}, { turn_id: intent.turn_id }), include_successor_offset: true });
        if (turn?.turn_state === 'ended' && (!intent.turn_id || String(turn.turn_id) === String(intent.turn_id))) {
          const targetTurnId = intent.turn_id || turn.turn_id;
          const sourceId = `interrupt-idle:${intent.intent_id}`;
          const alreadyStaged = current.lead_input?.pending_candidates?.[sourceId];
          let prepRes = null;
          if (alreadyStaged) {
            await leadInput.revisitPendingCandidates(this, current, { adapter });
            const prepared = current.lead_input?.prepared_completions?.[sourceId];
            if (prepared?.event) prepRes = { ok: true, event: prepared.event };
          } else {
            if (sourceEvidence.transcript && Number.isInteger(turn.successor_offset) && turn.successor_offset <= sourceEvidence.transcript.complete_offset) {
              sourceEvidence.transcript.complete_offset = turn.successor_offset;
            }
            const ev = {
              type: 'turn-ended',
              turn_id: targetTurnId,
              source_id: sourceId,
              implicit: true,
              ...(turn.interrupted ? { interrupted: true } : {}),
              source_evidence: sourceEvidence,
            };
            prepRes = await this.hook(name, ev, { spooled: true, receivedAt: new Date().toISOString(), deliveryId: sourceId, lockHeld: true });
          }
          if (prepRes?.ok && prepRes.event) {
            implicitToEmit = prepRes.event;
            await this.leadTerminal.reconcileInterruptionLocked(current, {
              kind: turn.interrupted ? 'provider_interrupted' : 'idle_confirmed',
              turn_id: targetTurnId,
            });
          }
        } else if (turn?.turn_state === 'active' && turn.turn_id && intent.turn_id && String(turn.turn_id) !== String(intent.turn_id)) {
          const attributedRec = Object.values(current.lead_input?.receipts || {}).find(r => r && String(r.turn_id) === String(turn.turn_id));
          if (attributedRec || turn.queued_input_id) {
            await this.leadTerminal.reconcileInterruptionLocked(current, {
              kind: 'successor_started',
              predecessor_turn_id: intent.turn_id,
              successor_turn_id: turn.turn_id,
              successor_receipt_id: attributedRec?.id || null,
              queued_input_id: turn.queued_input_id || null,
            });
          }
        }
      }
    }));
    if (implicitToEmit) await this.emitEvent(implicitToEmit);
  }
  async reconcileLostLeadPanes() {
    const candidates = Object.values(this.sessions).filter(s => s && s.transport !== 'native' && s.role === 'lead' && !s.active_switch && (s.lead_input?.enrolled || leadInput.hasUnsettledLeadInput(s)));
    if (!candidates.length) return;
    const live = this.liveTmux();
    if (!live) return;
    for (const candidate of candidates) {
      if (live.has(candidate.name)) continue;
      if (candidate.status === 'stopped' && !leadInput.hasUnsettledLeadInput(candidate)) continue;
      if (candidate.status !== 'ready' && candidate.status !== 'stopped') continue;
      await this.withSessionLock(candidate.name, async () => {
        const cur = this.sessions[candidate.name];
        if (!cur || cur.active_switch) return;
        const freshLive = this.liveTmux();
        if (!freshLive || freshLive.has(cur.name) || (cur.status !== 'ready' && cur.status !== 'stopped')) return;
        const adapter = adapters[cur.cli];
        if (typeof adapter?.reconcileSessionOnStop !== 'function' && typeof adapter?.turnPoller === 'function') {
          await adapter.turnPoller.call(this, cur.cli, { sessionName: cur.name }).catch(error => this.log(error));
        }
        await this.withHookLock(candidate.name, async () => {
          const current = this.sessions[candidate.name];
          if (!current || current.active_switch) return;
          await this.prepareOfflineHooksForSession(current.name);
          if (typeof adapter?.reconcileSessionOnStop === 'function') {
            await adapter.reconcileSessionOnStop.call(this, current, { lockHeld: true });
          }
          await leadInput.revisitPendingCandidates(this, current);
          if (current.status === 'ready') {
            await this.finalizeConfirmedStop(current, { lockHeld: true });
          } else {
            const changed = await leadInput.finalizeOnStop(this, current, { adapter, stopConfirmed: true });
            if (changed) await this.persistSessions();
          }
        });
      }).catch(error => this.log(error));
    }
  }
  async pollTrust() {
    const now = Date.now();
    await Promise.all(Object.values(this.sessions)
      .filter(session => adapters[session.cli]?.answerPrompts && session.status === 'starting'
        && now - new Date(session.relaunched_at || session.created_at).getTime() < 30_000)
      .map(session => this.checkReady(session)));
  }
  async settleUntrackedPromptClear(name) {
    await this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const current = this.sessions?.[name];
      if (!current || current.lead_input?.enrolled) return;
      const dir = this.stateDir ? path.join(this.stateDir, 'spool', 'events') : null;
      const files = dir ? await fsp.readdir(dir).catch(() => []) : [];
      let stillPending = false;
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const item = await readJson(path.join(dir, file), null);
        if (item && item.session === current.name && item.type === 'prompt-cleared') { stillPending = true; break; }
      }
      const li = current.lead_input;
      if (!stillPending && !current.prompt_open && !li?.legacy_prompt_pending && !li?.legacy_prompt_id && !li?.legacy_clears?.length) {
        leadInput.markLegacyClearAcknowledged(current);
        await this.persistSessions();
      }
    }));
  }
  // A permission prompt the service relayed is cleared once the pane shows the input screen again.
  async checkPrompt(session) {
    const result = await this.withSessionLock(session.name, () => this.withHookLock(session.name, async () => {
      const current = this.sessions?.[session?.name] || session;
      if (!current.prompt_open || current.lead_input?.enrolled) return { cleared: false };
      let pane;
      try { pane = this.pane(current.name); } catch { const live = this.liveTmux(); if (live && !live.has(current.name)) await this.checkStartupExit(current); return { cleared: false }; }
      if (!this.readyText(current, pane)) return { cleared: false };
      current.prompt_open = false;
      if (!current.lead_input?.enrolled) leadInput.markLegacyPromptCleared(current, false);
      const li = current.lead_input;
      const event = { type: 'prompt-cleared', session: current.name, thread_id: current.thread_id };
      if (li?.legacy_prompt_id) {
        event.legacy_prompt_id = li.legacy_prompt_id;
        if (li.legacy_prompt_generation != null) event.pane_generation = li.legacy_prompt_generation;
        delete li.legacy_prompt_generation;
        if (li.legacy_prompt_observed_at) event.observed_at = li.legacy_prompt_observed_at;
        event.delivery_id = crypto.randomUUID();
        event.prepared = true;
        (li.legacy_clears ||= []).push(event);
        delete li.legacy_prompt_id;
        await this.persistSessions();
        await this.spool('events', event);
        return { cleared: true, drain: true };
      }
      await this.persistSessions();
      if (this.emitEvent === MachineService.prototype.emitEvent) {
        await this.spool('events', { ...event, prepared: true });
        return { cleared: true, drain: true };
      }
      return { cleared: true, emit: event, sessionName: current.name };
    }));
    if (!result.cleared) return false;
    if (result.drain) setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    else if (result.emit) {
      await this.emitEvent(result.emit);
      await this.settleUntrackedPromptClear(result.sessionName);
    }
    return true;
  }
  retryPiStartupEnter(session) {
    this.piStartupRetries ||= new Map();
    const previous = this.piStartupRetries.get(session.name);
    if (previous) clearTimeout(previous.timer);
    const binding = submitBinding(session);
    const retry = { deadline: Date.now() + 60_000, lastEnter: 0 };
    this.piStartupRetries.set(session.name, retry);
    const check = () => {
      if (this.piStartupRetries.get(session.name) !== retry) return;
      if (this.sessions[session.name] !== session || !sameSubmitBinding(session, binding)
          || session.status !== 'ready' || session.end_reason || this.typing.isActive(session) || this.typing.hasTakenOver(session)
          || this.archiveFenced(session.thread_id) || Date.now() >= retry.deadline) {
        this.piStartupRetries.delete(session.name); return;
      }
      let pane; try { pane = this.pane(session.name); } catch { this.piStartupRetries.delete(session.name); return; }
      if (/Working\s*[─-]/.test(pane)) { this.piStartupRetries.delete(session.name); return; }
      if (pane.includes('Startup is still in progress') && Date.now() - retry.lastEnter >= 1000) {
        this.tmux(['send-keys', '-t', session.name, 'Enter']); retry.lastEnter = Date.now();
      }
      retry.timer = setTimeout(check, 500); retry.timer.unref();
    };
    retry.timer = setTimeout(check, 500); retry.timer.unref();
  }
  clearCompactionInput(name, expectedStartedAt = null) {
    const session = this.sessions?.[name];
    if (expectedStartedAt !== null && session?.compacting?.started_at !== expectedStartedAt) return false;
    const record = session?.compacting;
    const writable = () => {
      if (!session || !record) return false;
      try { this.assertSuccessionInput(session); } catch { return false; }
      const live = this.liveTmux();
      const sameBinding = Object.hasOwn(record, 'takeover_stamp')
        ? record.session_instance === (session.session_instance ?? null) && record.pane_generation === (session.pane_generation || 1)
          && record.takeover_stamp === JSON.stringify(session.typing_takeover ?? null)
        : !session.typing_takeover;
      return this.sessions?.[name] === session && session.compacting === record && session.status === 'ready' && !session.end_reason
        && live?.has(name) && sameBinding && !this.typing.isActive(session) && !this.archiveInputClosed(session.thread_id)
        && !leadInput.hasUnsettledLeadInput(session);
    };
    if (!writable()) return false;
    this.tmux(['send-keys', '-t', name, 'Escape']);
    if (!writable()) return false;
    this.tmux(['send-keys', '-t', name, 'C-u']);
    return true;
  }
  stopCompactionWatcher(name) {
    const watcher = this.compactionWatchers?.get(name);
    if (watcher) { clearTimeout(watcher.timer); this.compactionWatchers.delete(name); }
  }
  async finishCompaction(session, ok, error, { wait = true } = {}) {
    this.stopCompactionWatcher(session.name);
    session.compacting = null;
    session.context_tokens = adapters[session.cli].contextTokens(session);
    await this.persistSessions();
    const event = { type: 'compact-ended', session: session.name, thread_id: session.thread_id, ok, ...(error ? { error } : {}), context_tokens: session.context_tokens };
    if (wait) await this.emitEvent(event);
    else setImmediate(() => this.emitEvent(event).catch(err => this.log(err)));
  }
  async prepareOfflineHooksForSession(targetName) {
    const dir = path.join(this.stateDir, 'spool', 'events');
    for (const file of (await fsp.readdir(dir).catch(() => [])).filter(f => f.endsWith('.json')).sort()) {
      const receivedAt = nowIso();
      const payload = await readJson(path.join(dir, file), null);
      if (!payload || payload.prepared === true || payload.session !== targetName) continue;
      const deliveryId = payload.delivery_id || this.deliveryId(file);
      const spooledMatch = /^(\d{13,15})-/.exec(file);
      const spooledAt = spooledMatch ? Number(spooledMatch[1]) : null;
      try {
        const result = await this.hook(payload.session, payload, { spooled: true, receivedAt, receiptSource: 'raw-spool', deliveryId, spooledAt, rawFile: file, lockHeld: true });
        if (result.deferred) continue;
        if (result.consumed) await fsp.rm(path.join(dir, file), { force: true });
        else if (result.ignored) await this.rejectSpool('events', file, 'event ignored by the live hook handler');
        else await atomicWrite(path.join(dir, file), `${json({ ...result.event, delivery_id: result.event.delivery_id || deliveryId })}\n`);
      } catch (error) {
        if (!error.retryVerifierReport) await this.rejectSpool('events', file, error.message || String(error));
      }
    }
  }
  async prepareOfflineHooks() {
    const dir = path.join(this.stateDir, 'spool', 'events');
    for (const file of (await fsp.readdir(dir)).filter(f => f.endsWith('.json')).sort()) {
      const receivedAt = nowIso();
      const payload = await readJson(path.join(dir, file), null);
      if (!payload || payload.prepared === true) continue;
      const deliveryId = payload.delivery_id || this.deliveryId(file);
      const spooledMatch = /^(\d{13,15})-/.exec(file);
      const spooledAt = spooledMatch ? Number(spooledMatch[1]) : null;
      try {
        const result = await this.hook(payload.session, payload, { spooled: true, receivedAt, receiptSource: 'raw-spool', deliveryId, spooledAt, rawFile: file });
        if (result.deferred) continue;
        if (result.consumed) await fsp.rm(path.join(dir, file), { force: true });
        else if (result.ignored) await this.rejectSpool('events', file, 'event ignored by the live hook handler');
        else await atomicWrite(path.join(dir, file), `${json({ ...result.event, delivery_id: result.event.delivery_id || deliveryId })}\n`);
      } catch (error) {
        if (!error.retryVerifierReport) await this.rejectSpool('events', file, error.message || String(error));
      }
    }
  }
  async recoverCompactions() {
    const live = this.liveTmux();
    for (const session of Object.values(this.sessions)) {
      if (!session.compacting) continue;
      if (session.status === 'ready' && (!live || live.has(session.name))) this.watchCompaction(session.name);
      else await this.finishCompaction(session, false, 'session ended during compaction');
    }
  }
  watchCompaction(name) {
    this.compactionWatchers ||= new Map();
    if (this.compactionWatchers.has(name)) return;
    const watcher = {}; this.compactionWatchers.set(name, watcher);
    const poll = async () => {
      if (this.compactionWatchers.get(name) !== watcher) return;
      const session = this.sessions[name];
      if (!session?.compacting) { this.stopCompactionWatcher(name); return; }
      const adapter = adapters[session.cli], live = this.liveTmux();
      if (session.status === 'stopped' || (live && !live.has(name))) { await this.finishCompaction(session, false, 'session ended during compaction'); return; }
      let pane, ready = false, state = 'running';
      try { pane = this.pane(name); ready = adapter.compactReady(session, pane); state = adapter.compactState(session, pane, { transcriptSize: session.compacting.baseline_size }); } catch { /* keep the guard until the pane can be checked */ }
      if (!session.compacting.cancelling && state === 'done') { await this.finishCompaction(session, true); return; }
      const startedAt = session.compacting.started_at;
      if (!session.compacting.cancelling && (state === 'failed' || Date.now() - session.compacting.started_at >= (this.compactTimeoutMs ?? 90000))) {
        await this.withSessionLock(name, async () => {
          const cur = this.sessions[name];
          if (!cur?.compacting || cur.compacting.started_at !== startedAt) return;
          cur.compacting.cancelling = true;
          cur.compacting.error ||= state === 'failed' ? 'compaction failed' : 'compaction timed out';
          await this.persistSessions();
          if (!ready) this.clearCompactionInput(name, startedAt);
        });
      }
      if (session.compacting.cancelling && ready) { await this.finishCompaction(session, false, session.compacting.error || 'compaction failed'); return; }
      if (this.compactionWatchers.get(name) === watcher) { watcher.timer = setTimeout(() => poll().catch(error => this.log(error)), this.compactPollMs ?? 500); watcher.timer.unref(); }
    };
    poll().catch(error => { this.stopCompactionWatcher(name); this.log(error); });
  }
  async compact(name) {
    const session = this.managed(name), adapter = adapters[session.cli];
    if (session.transport === 'native') throw Object.assign(new Error('terminal compaction unavailable for native sessions'), { status: 409 });
    const generation = session.pane_generation || 1, instance = session.session_instance ?? null, takeover = JSON.stringify(session.typing_takeover ?? null);
    const check = () => {
      this.typing.assertUnattended(session);
      this.assertSuccessionInput(session);
      if (this.archiveInputClosed(session.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      const live = this.liveTmux();
      if (session.compacting) throw Object.assign(new Error('session is compacting'), { status: 409 });
      if (leadInput.hasUnsettledLeadInput(session)) throw Object.assign(new Error('lead input or turn completion is unsettled'), { status: 409 });
      if (this.sessions[name] !== session || (session.session_instance ?? null) !== instance || (session.pane_generation || 1) !== generation || !live || !live.has(name) || session.status !== 'ready' || session.end_reason || session.turn_active || this.submitting.has(name) || !connectors.manifest(session.cli)?.capabilities.runtimeCompact)
        throw Object.assign(new Error('session is not ready for compaction'), { status: 409 });
    };
    check();
    const deadline = Date.now() + (this.compactIdleWaitMs ?? 5000);
    while (!adapter.compactReady(session, this.pane(name))) {
      if (Date.now() >= deadline) throw Object.assign(new Error('session is not idle'), { status: 409 });
      await new Promise(resolve => setTimeout(resolve, Math.min(100, Math.max(0, deadline - Date.now())))); check();
    }
    let baseline, record, entered = false;
    await this.withSessionLock(name, async () => {
      check();
      if (JSON.stringify(session.typing_takeover ?? null) !== takeover || !adapter.compactReady(session, this.pane(name))) throw Object.assign(new Error('session is not idle'), { status: 409 });
      baseline = adapter.submitBaseline(session, this.pane(name));
      invalidateManagedTurn(session, 'compact');
      record = session.compacting = { started_at: Date.now(), baseline_size: baseline.transcriptSize, cancelling: false, error: null, takeover_stamp: takeover, session_instance: instance, pane_generation: generation };
      await this.persistSessions();
    });
    const active = () => this.sessions[name] === session && session.compacting === record && !record.cancelling && (session.session_instance ?? null) === instance && (session.pane_generation || 1) === generation && session.status === 'ready' && !session.end_reason && !this.archiveFenced(session.thread_id);
    const writable = () => {
      try { this.assertSuccessionInput(session); } catch { return false; }
      return active() && !this.archiveInputClosed(session.thread_id) && Boolean(this.liveTmux()?.has(name)) &&
        !this.submitting.has(name) && !leadInput.hasUnsettledLeadInput(session) && !this.typing.isActive(session) && JSON.stringify(session.typing_takeover ?? null) === takeover;
    };
    let verdict = 'dropped';
    try {
      for (let attempt = 0; attempt <= (this.submitMaxRetries ?? 2); attempt++) {
        const wrote = await this.withSessionLock(name, async () => {
          if (!writable()) return false;
          if (attempt === 0 || verdict === 'dropped') {
            const buffer = `wc-${crypto.randomUUID()}`;
            if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: adapter.compactCommand() }).ok) throw new Error('load failed');
            if (!writable()) { this.tmux(['delete-buffer', '-b', buffer]); return false; }
            if (!this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', name]).ok) { this.tmux(['delete-buffer', '-b', buffer]); throw new Error('paste failed'); }
            if ((this.pasteSettleMs ?? 50) > 0) await new Promise(resolve => setTimeout(resolve, this.pasteSettleMs ?? 50));
          }
          if (!writable()) return false;
          if (!this.tmux(['send-keys', '-t', name, 'Enter']).ok) throw new Error('enter failed');
          entered = true; return true;
        });
        if (!wrote) { if (active()) this.watchCompaction(name); return { ok: true }; }
        const until = Date.now() + (this.submitVerifyTimeoutMs ?? 1000);
        do {
          if (!active()) return { ok: true };
          verdict = await adapter.compactAccepted(session, this.pane(name), baseline);
          if (verdict === 'accepted') break;
          if (Date.now() < until) await new Promise(resolve => setTimeout(resolve, Math.min(this.submitVerifyPollMs ?? 100, Math.max(0, until - Date.now()))));
        } while (Date.now() < until);
        if (verdict === 'accepted' || verdict === 'inconclusive') { if (active()) this.watchCompaction(name); return { ok: true }; }
      }
    } catch { if (!active()) return { ok: true }; if (entered) { this.watchCompaction(name); return { ok: true }; } }
    await this.withSessionLock(name, async () => {
      if (!writable()) { if (active()) this.watchCompaction(name); return; }
      this.clearCompactionInput(name, record.started_at); session.compacting = null; await this.persistSessions();
    });
    if (session.compacting === record) return { ok: true };
    throw Object.assign(new Error('session did not accept compaction command'), { status: 503 });
  }
  messageStartFile(instance) {
    return path.join(this.stateDir, 'message-start', crypto.createHash('sha256').update(instance).digest('hex') + '.json');
  }
  async messageStartRecord(instance) {
    if (typeof instance !== 'string' || !instance) return null;
    try {
      const record = JSON.parse(await fsp.readFile(this.messageStartFile(instance), 'utf8'));
      if (record?.instance !== instance || !record.data?.chains || !record.data?.retired) throw new Error('invalid watch ledger');
      return record;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw Object.assign(new Error('message start ledger unavailable'), { status: 503 });
    }
  }
  indexMessageStart(name, instance) {
    this.messageStartInstances ||= new Map();
    if (!this.messageStartInstances.has(name)) this.messageStartInstances.set(name, new Set());
    this.messageStartInstances.get(name).add(instance);
  }
  hasMessageStart(session) {
    return !!session?.session_instance && !!this.messageStartInstances?.get(session.name)?.has(session.session_instance);
  }
  async isWatchedSubmitId(session, id) {
    if (!id || session.role === 'lead') return false;
    const instances = new Set([session.session_instance, ...(this.messageStartInstances?.get(session.name) || [])]);
    for (const instance of instances) {
      if (instance && await this.messageStartController().hasId(instance, id)) return true;
    }
    return false;
  }
  messageStartController() {
    if (this.messageStart) return this.messageStart;
    const current = instance => Object.values(this.sessions).find(s => s.session_instance === instance);
    const exact = (instance, generation) => {
      const s = current(instance);
      if (!s || (s.pane_generation || 1) !== generation || !this.liveTmux()?.has(s.name)) throw new Error('pane unavailable');
      return s;
    };
    const pane = (instance, generation, keys, opts) => {
      const s = exact(instance, generation);
      if (!keys) return this.pane(s.name);
      const target = writablePane(s, keys, opts);
      return this.pane(s.name, false, 0, target);
    };
    const writablePane = (s, keys, { allowTypingActive = false, allowTakeoverChange = false } = {}) => {
      if (!allowTypingActive) this.typing.assertUnattended(s);
      const physical = this.legacySubmitPane(s);
      const takeover = s.typing_takeover?.stamp;
      keys.physical ??= { ...physical, takeover };
      if (physical.target !== keys.physical.target || physical.server !== keys.physical.server || (!allowTakeoverChange && takeover !== keys.physical.takeover)) throw new Error('session pane changed during watched submission');
      return physical.target;
    };
    this.messageStart = createMessageStart({
      now: this.options.messageStartNow || messageStartNow, cadenceMs: this.options.messageStartSampleMs ?? 10000,
      enterClearTimeoutMs: this.options.messageStartEnterClearTimeoutMs,
      settleMs: this.handoffSettleMs,
      settlePollMs: this.pastePollMs,
      pasteLandTimeoutMs: this.pasteLandTimeoutMs,
      pasteLandStableMs: this.pasteStableMs,
      pasteLandPollMs: this.pastePollMs,
      isTakeoverLive: instance => {
        const s = current(instance);
        return Boolean(s && (this.typing.isActive(s) || this.typing.hasPendingAcquire?.(s)));
      },
      dismissOverlay: async (instance, generation, keys) => {
        const s = exact(instance, generation), target = writablePane(s, keys);
        return this.dismissSafeOverlay(s, target);
      },
      load: async instance => (await this.messageStartRecord(instance))?.data || null,
      save: async (instance, data) => {
        const existing = await this.messageStartRecord(instance), s = current(instance);
        if (!existing && !s) throw new Error('unknown session instance');
        const name = existing?.name || s.name;
        await writeReportFile(this.messageStartFile(instance), JSON.stringify({ instance, name, thread_id: existing?.thread_id || s.thread_id, data }));
        this.indexMessageStart(name, instance);
      },
      scope: async (instance, generation) => {
        const s = exact(instance, generation);
        const { cli, cli_session_id, source_transcript, codex_thread_id, agy_conversation_id, kimi_session_id,
          kimi_log_id, account, account_dir, worktree, primary_worktree, pane_generation, turn_end_seq } = s;
        return { cli, cli_session_id, source_transcript, codex_thread_id, agy_conversation_id, kimi_session_id,
          kimi_log_id, account, account_dir, worktree, primary_worktree, pane_generation, turn_end_seq: turn_end_seq || 0,
          typing_stamp: s.typing_takeover?.stamp };
      },
      boundary: async (instance, generation, scope, keys) => adapters[scope.cli].messageStartBoundary(scope, pane(instance, generation, keys)),
      retryAllowed: (instance, attempts) => {
        const stamp = current(instance)?.typing_takeover?.stamp;
        return !stamp || attempts.every(attempt => attempt.no_keys || attempt.scope?.typing_stamp === stamp);
      },
      draftRecoveryEligible: (_instance, attempt) => adapters[attempt.scope?.cli]?.messageStartRecoverDraftMismatch === true,
      canRecoverDraft: (instance, attempt) => {
        if (adapters[attempt.scope?.cli]?.messageStartRecoverDraftMismatch !== true) return false;
        let s;
        try { s = exact(instance, attempt.pane_generation); } catch { return false; }
        return s.status === 'ready' && !s.end_reason && !s.archived_pending &&
          !s.active_switch && !this.archiveInputClosed(s.thread_id);
      },
      evidence: async (instance, attempt) => {
        const adapter = adapters[attempt.scope?.cli];
        if (!adapter?.messageStartEvidence) return { disposition: 'unavailable' };
        let screen = ''; try { screen = pane(instance, attempt.pane_generation); } catch { /* original transcript remains authoritative */ }
        const proof = await adapter.messageStartEvidence(attempt.scope, attempt.boundary, attempt.payload.text, screen);
        const s = current(instance);
        if (proof.disposition === 'started' && (s?.pane_generation || 1) === attempt.pane_generation
            && (s?.turn_end_seq || 0) > attempt.scope.turn_end_seq && proof.turn_state === 'ended') {
          proof.turn_end_seq = s.turn_end_seq;
        }
        return proof;
      },
      observe: async (instance, generation, keys) => {
        const s = exact(instance, generation);
        const screen = pane(instance, generation, keys, { allowTypingActive: true, allowTakeoverChange: true });
        const adapter = adapters[s.cli];
        const o = adapter.observeTerminalState(s, screen);
        let successionOpen = true;
        try { this.assertSuccessionInput(s); } catch { successionOpen = false; }
        const eligible = successionOpen && s.role !== 'lead' && s.status === 'ready' && !s.end_reason && !s.archived_pending && !s.compacting && !s.prompt_open && !s.active_switch && !s.lead_terminal?.active_prompt && !s.lead_input?.enrolled && !this.archiveInputClosed(s.thread_id);
        const physical = this.legacySubmitPane(s);
        const activityRes = this.tmux(['display-message', '-p', '-t', physical.target, ownPaste.CLIENT_ACTIVITY_FORMAT]);
        const client_activity = activityRes.ok ? ownPaste.parseClientActivity(activityRes.stdout) : null;
        return {
          ...ownPaste.normalize(o, screen),
          eligible,
          session_instance: instance,
          pane_generation: generation,
          continuityNow: () => ({
            session_instance: s.session_instance,
            pane_generation: s.pane_generation || 1,
            physical: { server: physical.server, target: physical.target },
            typing_stamp: s.typing_takeover?.stamp ?? null,
            client_activity,
          }),
        };
      },
      paste: async (instance, generation, text, keys) => {
        const s = exact(instance, generation), target = writablePane(s, keys), buffer = `wc-${crypto.randomUUID()}`;
        if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: text }).ok) throw new Error('load failed');
        if (!this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', target]).ok) { this.tmux(['delete-buffer', '-b', buffer]); throw new Error('paste failed'); }
      },
      enter: async (instance, generation, keys) => {
        const s = exact(instance, generation), target = writablePane(s, keys);
        if (!this.tmux(['send-keys', '-t', target, 'Enter']).ok) throw new Error('enter failed');
        this.activity.input(s.name);
        this.idleSince?.delete(s.name);
        if (s.idle_backstop) s.idle_backstop.submitted_since = true;
      },
      started: async (instance, attempt, verdict) => {
        const s = current(instance);
        if (!s || s.status !== 'ready' || s.end_reason || (s.pane_generation || 1) !== attempt.pane_generation
          || verdict.turn_state === 'ended' || (s.turn_end_seq || 0) !== attempt.scope?.turn_end_seq) return;
        s.turn_active = true;
        await this.persistSessions();
      },
      spool: async (instance, verdict) => {
        const record = await this.messageStartRecord(instance);
        if (!record) throw new Error('unknown session instance');
        const dir = path.join(this.stateDir, 'spool', 'events');
        if (!(await fsp.readdir(dir).catch(() => [])).some(f => f.endsWith(`-${verdict.delivery_id}.json`))) await this.spool('events', { ...verdict, session: record.name, thread_id: record.thread_id, prepared: true }, { durable: true });
      },
    });
    return this.messageStart;
  }
  async messageStartKnown(name, instance) {
    const s = this.sessions[name];
    if (s?.session_instance === instance) return true;
    return (await this.messageStartRecord(instance))?.name === name;
  }
  async withMessageStartLock(name, fn) {
    this.messageStartLocks ||= new Map();
    const prior = this.messageStartLocks.get(name) || Promise.resolve();
    const next = prior.catch(() => {}).then(fn);
    this.messageStartLocks.set(name, next);
    try { return await next; } finally { if (this.messageStartLocks.get(name) === next) this.messageStartLocks.delete(name); }
  }
  async messageStartRoute(name, action, input) {
    return this.withMessageStartLock(name, () => this.messageStartRouteLocked(name, action, input));
  }
  async messageStartRouteLocked(name, action, input) {
    const s = this.sessions[name];
    if (action === 'capability') {
      if (!s) throw Object.assign(new Error('unknown session'), { status: 404, reason: 'unknown_session' });
      const adapter = adapters[s.cli];
      return { version: 1, supported: !!(adapter?.messageStartBoundary && adapter?.messageStartEvidence && adapter?.observeTerminalState), session_instance: s.session_instance, pane_generation: s.pane_generation || 1 };
    }
    const safeId = id => typeof id === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id);
    if (!input || input.version !== 1 || !safeId(input.chain_id) || (action !== 'ack' && !safeId(input.attempt_id)) || typeof input.session_instance !== 'string' || !input.session_instance || typeof input.chain_id !== 'string' || !input.chain_id || (action !== 'ack' && (typeof input.attempt_id !== 'string' || !input.attempt_id))) throw Object.assign(new Error('invalid request'), { status: 400 });
    if (!await this.messageStartKnown(name, input.session_instance)) throw Object.assign(new Error('unknown session instance'), { status: 404, reason: 'unknown_session' });
    return this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const controller = this.messageStartController();
      if (action === 'submit') {
        const session = this.sessions[name], adapter = adapters[session?.cli];
        if (!session || session.session_instance !== input.session_instance || !adapter?.messageStartBoundary || !adapter?.messageStartEvidence || !adapter?.observeTerminalState) throw Object.assign(new Error('message start unavailable'), { status: 409 });
        if (session.role === 'lead') throw Object.assign(new Error('message start unavailable'), { status: 409 });
        if (legacyAttempt(session, input.attempt_id) || session.accepted_submits?.[input.attempt_id]
            || this.acceptedSubmits?.get(name)?.has(input.attempt_id) || session.managed_turn?.submit_id === input.attempt_id
            || session.restart_submit?.submit_id === input.attempt_id) {
          throw Object.assign(new Error('legacy identity reserved'), { status: 409 });
        }
        const legacyVerifying = this.legacySubmitClaims?.has(name);
        if ((legacyVerifying || this.typing.isActive(session)) && !await controller.hasId(input.session_instance, input.attempt_id)) {
          this.typing.assertUnattended(session);
          throw Object.assign(new Error('submission is being verified'), { status: 503 });
        }
        try { return await controller.submit(input); } catch (error) { error.status ||= 409; throw error; }
      }
      if (action === 'status') return controller.status(input);
      return controller.ack(input);
    }));
  }
  async sampleMessageStarts() {
    const now = (this.options?.messageStartNow || messageStartNow)();
    if (this.messageStartSampledAt !== undefined && now - this.messageStartSampledAt < (this.options?.messageStartSampleMs ?? 10000)) return;
    this.messageStartSampledAt = now;
    let live, liveRead = false;
    for (const s of Object.values(this.sessions)) {
      if (!this.hasMessageStart(s)) continue;
      const record = await this.messageStartRecord(s.session_instance).catch(error => { this.log(error.message); return null; });
      if (!record || !Object.keys(record.data.chains).length) continue;
      await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
        if (this.sessions[s.name] !== s) return;
        if (!liveRead) { live = this.liveTmux(); liveRead = true; }
        if (live && !live.has(s.name) && !s.active_switch) await this.messageStartController().stop(s.session_instance);
        else await this.messageStartController().sample(s.session_instance);
      }));
    }
  }
  legacySubmitPane(session) {
    if (!session.session_instance) return { target: session.name, server: null };
    const result = this.tmux(['display-message', '-p', '-t', `=${session.name}:`,
      '#{session_name}\t#{pid}\t#{window_id}\t#{pane_id}\t#{pane_dead}']);
    const [name, server, window, pane, dead] = result.stdout?.trim().split('\t') || [];
    if (!result.ok || name !== session.name || !/^\d+$/.test(server || '') || !/^@\d+$/.test(window || '') || !/^%\d+$/.test(pane || '') || dead !== '0') {
      throw Object.assign(new Error('session pane is not live'), { status: 409 });
    }
    return { target: `=${name}:${window}.${pane}`, server };
  }
  assertLegacyComposer(session, adapter, target) {
    let composer;
    if (typeof adapter?.manualResumeComposer === 'function') {
      // One tmux command list pairs the unjoined viewport with its cursor and mode.
      const result = this.tmux(['display-message', '-p', '-t', target,
        '#{cursor_x}\t#{cursor_y}\t#{pane_height}\t#{pane_in_mode}',
        ';', 'capture-pane', '-p', '-t', target]);
      const newline = result.stdout?.indexOf('\n') ?? -1;
      const fields = result.stdout?.slice(0, newline).split('\t') || [];
      if (result.ok && newline >= 0 && /^\d+$/.test(fields[0]) && /^\d+$/.test(fields[1]) &&
          /^\d+$/.test(fields[2]) && /^[01]$/.test(fields[3]) && fields.length === 4) {
        const [cursorX, cursorY, paneHeight, inMode] = fields.map(Number);
        composer = adapter.manualResumeComposer(session, scrubOutput(result.stdout.slice(newline + 1)), {
          cursorX, cursorY, paneHeight, inMode: inMode === 1,
        });
      }
    } else {
      const pane = this.pane(session.name, false, 0, target);
      composer = adapter?.observeTerminalState?.(session, pane)?.composer ?? adapter?.leadInputComposer?.(session, pane);
    }
    if (composer?.focused !== true || composer.empty !== true || composer.found === false) {
      throw Object.assign(new Error('terminal composer is not confirmed empty'), { status: 409, code: 'typing_draft' });
    }
  }
  dropLegacyAttempt(session, id) {
    if (session.legacy_submit_attempts) session.legacy_submit_attempts = session.legacy_submit_attempts.filter(attempt => attempt.id !== id);
  }
  async retainedLegacySubmit(name, id) {
    if (!this.stateDir || !/^wc-[A-Za-z0-9._-]+$/.test(name)) return null;
    const records = await readJson(path.join(this.stateDir, 'legacy-submit-custody', `${name}.json`), []);
    return records.find(attempt => attempt.id === id) || null;
  }
  async retainedFollowUpdate(name, id) {
    if (!this.stateDir || !/^wc-[A-Za-z0-9._-]+$/.test(name)) return null;
    const records = await readJson(path.join(this.stateDir, 'follow-update-custody', `${name}.json`), []);
    return records.find(rec => rec.id === id) || null;
  }
  async updateRetainedFollowUpdate(name, rec) {
    if (!this.stateDir || !/^wc-[A-Za-z0-9._-]+$/.test(name) || !rec?.id) return;
    const followFile = path.join(this.stateDir, 'follow-update-custody', `${name}.json`);
    const retainedFollow = await readJson(followFile, []);
    const byFollowId = new Map(retainedFollow.map(item => [item.id, item]));
    const settled = rec.state === 'no_effect' || rec.turn_ended === true;
    const stored = settled ? (({ text: _text, ...rest }) => rest)(rec) : { ...rec };
    byFollowId.set(rec.id, stored);
    await atomicWrite(followFile, json([...byFollowId.values()]));
  }
  async retainLegacySubmitsOnStop(session) {
    if (session.follow_updates && Object.keys(session.follow_updates).length > 0 && this.stateDir) {
      const followFile = path.join(this.stateDir, 'follow-update-custody', `${session.name}.json`);
      const retainedFollow = await readJson(followFile, []);
      const byFollowId = new Map(retainedFollow.map(rec => [rec.id, rec]));
      for (const rec of Object.values(session.follow_updates)) {
        if (!rec) continue;
        const settled = rec.state === 'no_effect' || rec.turn_ended === true;
        const stored = settled ? (({ text: _text, ...rest }) => rest)(rec) : { ...rec };
        stored.transcript_path ||= session.source_transcript || null;
        stored.cli ||= session.cli;
        stored.cli_session_id ||= session.cli_session_id || null;
        stored.account_dir ||= session.account_dir || null;
        byFollowId.set(rec.id, stored);
      }
      await atomicWrite(followFile, json([...byFollowId.values()]));
    }
    const records = session.legacy_submit_attempts?.filter(attempt =>
      attempt.state === 'terminal_transferred' || !['done', 'aborted'].includes(session.accepted_submits?.[attempt.id]?.state));
    if (!records?.length) return;
    const file = path.join(this.stateDir, 'legacy-submit-custody', `${session.name}.json`);
    const retained = await readJson(file, []);
    const byAttempt = new Map(retained.map(attempt => [attempt.attempt_id ?? attempt.id, attempt]));
    for (const attempt of records) byAttempt.set(attempt.attempt_id ?? attempt.id, attempt);
    await atomicWrite(file, json([...byAttempt.values()]));
  }
  async transferLegacyForTypingLocked(session) {
    // Once someone types, the box is theirs. An unconfirmed first message is pasted
    // again when the box is empty, never finished by pressing Enter on what is there.
    if (['starting', 'stuck'].includes(session.status)) {
      this.pendingPastes?.delete(session.name);
      this.pendingPasteMeta?.delete(session.name);
    }
    const records = session.legacy_submit_attempts || [];
    const boundaries = Object.entries(session.protected_submits || {});
    if (session.protected_submit && !boundaries.some(([id]) => id === session.protected_submit.id)) {
      boundaries.push([session.protected_submit.id, session.protected_submit]);
    }
    // Before the write-intent journal, a protected pending receipt and its
    // bound provider boundary were the only durable evidence of a possible write.
    for (const [id, boundary] of boundaries) {
      const receipt = session.accepted_submits?.[id];
      if (!id || legacyAttempt(session, id) || receipt?.accepted !== false ||
          boundary?.id !== id || boundary.pane_generation !== (session.pane_generation || 1)) continue;
      records.push({ id, attempt_id: crypto.randomUUID(), text: boundary.text, ...submitBinding(session), state: 'pending', evidence: boundary });
    }
    if (!records.length) return;
    session.legacy_submit_attempts = records;
    const physical = this.legacySubmitPane(session);
    let changed = false;
    for (const attempt of records) {
      if (!sameSubmitBinding(session, attempt) || attempt.state === 'terminal_transferred') continue;
      if (attempt.target && (attempt.target !== physical.target || attempt.server !== physical.server)) continue;
      const { id } = attempt;
      const receipt = session.accepted_submits?.[id];
      const boundary = boundaries.find(([boundaryId]) => boundaryId === id)?.[1];
      if (['done', 'aborted'].includes(receipt?.state) || receipt?.provider_turn_id || boundary?.turn_id) continue;
      attempt.state = 'terminal_transferred';
      if (boundary) attempt.evidence = boundary;
      if (session.protected_submits) delete session.protected_submits[id];
      if (session.protected_submit?.id === id) delete session.protected_submit;
      if (receipt) delete session.accepted_submits[id];
      if (session.managed_turn?.submit_id === id) invalidateManagedTurn(session, 'terminal_transferred');
      changed = true;
    }
    if (changed) {
      this.pendingPastes?.delete(session.name);
      this.pendingPasteMeta?.delete(session.name);
      await this.persistSessions();
      const claim = this.legacySubmitClaims?.get(session.name);
      if (claim?.session === session && claim.intent?.state === 'terminal_transferred') {
        this.legacySubmitClaims.delete(session.name);
        this.submitting.delete(session.name);
      }
    }
  }
  followUpdateResponse(rec, { duplicate = false, includeOk = true } = {}) {
    const subState = rec.state === 'consumed'
      ? (rec.turn_ended ? 'done' : 'running')
      : (rec.state === 'no_effect' ? 'aborted' : 'pending');
    return {
      ...(includeOk ? { ok: true } : {}),
      ...(duplicate ? { duplicate: true } : {}),
      id: rec.id,
      submission: { id: rec.id, state: subState },
      follow_update: { state: rec.state, turn_ended: Boolean(rec.turn_ended) },
      session_instance: rec.session_instance,
      pane_generation: rec.pane_generation,
      account: rec.account,
    };
  }
  async pruneHistoricalProtectedSubmits(session, adapter) {
    if (!session?.protected_submits) return false;
    let changed = false;
    const currentGen = session.pane_generation || 1;
    const protectedCapable = isProtectedSubmit(session, adapter);
    for (const [pendingId, boundary] of Object.entries(session.protected_submits)) {
      const acceptedState = session.accepted_submits?.[pendingId]?.state;
      const staleGen = boundary?.pane_generation != null && boundary.pane_generation !== currentGen;
      if (!boundary || ['done', 'aborted'].includes(boundary.state) || ['done', 'aborted'].includes(acceptedState) || staleGen) {
        delete session.protected_submits[pendingId];
        changed = true;
        continue;
      }
      if (protectedCapable && typeof adapter?.submissionOutcome === 'function') {
        const outcome = await adapter.submissionOutcome({ ...session, protected_submit: boundary });
        if (outcome && outcome.id === pendingId && ['done', 'aborted'].includes(outcome.state)) {
          if (session.protected_submit?.id === pendingId) session.protected_submit.state = outcome.state;
          if (session.accepted_submits?.[pendingId]) session.accepted_submits[pendingId].state = outcome.state;
          delete session.protected_submits[pendingId];
          changed = true;
        }
      } else if (!protectedCapable && !session.turn_active) {
        delete session.protected_submits[pendingId];
        changed = true;
      } else if (!session.turn_active && session.accepted_submits?.[pendingId]?.turnEndSeq != null
                 && (session.turn_end_seq || 0) > session.accepted_submits[pendingId].turnEndSeq) {
        delete session.protected_submits[pendingId];
        changed = true;
      }
    }
    if (changed && !Object.keys(session.protected_submits).length && session.protected_submit?.state !== 'running') {
      session.turn_active = false;
    }
    return changed;
  }
  async checkFollowUpdateEvidence(session, rec, adapter, event = null, { turnEndedResult = null, detached = false } = {}) {
    if (!rec || !adapter) return { consumed: false, turn_ended: false };
    if (!session.source_transcript && rec.transcript_path) session.source_transcript = rec.transcript_path;
    if (!session.source_transcript && typeof adapter?.findTranscript === 'function' && session.cli_session_id) {
      try { session.source_transcript = await adapter.findTranscript(session, session.account_dir) || null; } catch {}
    }
    if (typeof adapter.followUpdateEvidence === 'function') {
      return await adapter.followUpdateEvidence(session, rec, event);
    }
    if (isProtectedSubmit(session, adapter)) {
      if (event?.type === 'turn-ended' && turnEndedResult?.submission?.id === rec.id) {
        return { consumed: true, turn_ended: ['done', 'aborted'].includes(turnEndedResult.submission.state) };
      }
      if (typeof adapter.submissionOutcome === 'function') {
        const boundary = rec.protected_boundary || session.protected_submits?.[rec.id] || (session.protected_submit?.id === rec.id ? session.protected_submit : null);
        if (boundary) {
          const outcome = await adapter.submissionOutcome({ ...session, protected_submit: boundary });
          if (outcome?.id === rec.id) {
            if (['done', 'aborted'].includes(outcome.state)) return { consumed: true, turn_ended: true };
            if (outcome.consumed === true) return { consumed: true, turn_ended: false };
          }
        }
      }
      return { consumed: false, turn_ended: false };
    }
    if (typeof adapter.leadInputEvidence === 'function' && rec.boundary) {
      let pane = null;
      if (!detached) { try { pane = this.pane(session.name); } catch {} }
      const ev = await adapter.leadInputEvidence(session, { id: rec.id, text: rec.text, boundary: rec.boundary }, pane);
      if (ev?.disposition === 'accepted' || ev?.disposition === 'queued') {
        if (rec.follow_update_delegated === true) {
          if (ev.disposition !== 'accepted' || !leadInput.hasFollowInputProof({ transcript_record: ev.transcript_record })) {
            return { consumed: false, turn_ended: false };
          }
        }
        let turnEnded = ev.turn_state === 'ended';
        if (!turnEnded && event && ['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type)) {
          if (event.turn_id != null && ev.turn_id != null && String(event.turn_id) === String(ev.turn_id)) {
            turnEnded = true;
          }
        }
        if (!turnEnded && typeof adapter.leadInputTurn === 'function') {
          const turnState = await adapter.leadInputTurn(session, pane, {
            turn_id: ev.turn_id,
            active_turn_id: ev.turn_id,
            receipts: { [rec.id]: { id: rec.id, disposition: 'accepted', turn_id: ev.turn_id, transcript_record: ev.transcript_record, boundary: rec.boundary } },
          });
          if (turnState?.turn_state === 'ended') turnEnded = true;
        }
        return { consumed: true, turn_ended: turnEnded };
      }
      return { consumed: false, turn_ended: false };
    }
    if (typeof adapter.submitEvidence === 'function' && rec.baseline && rec.text) {
      const ok = await adapter.submitEvidence(session, rec.baseline, rec.text) === true;
      return { consumed: ok, turn_ended: false };
    }
    return { consumed: false, turn_ended: false };
  }
  async settleFollowUpdatesOnTurnEnd(session, event = null, turnEndedResult = null) {
    if (!session?.follow_updates) return false;
    const adapter = adapters[session.cli];
    let changed = false;
    for (const rec of Object.values(session.follow_updates)) {
      if (!rec || rec.state === 'no_effect' || rec.turn_ended) continue;
      const ev = await this.checkFollowUpdateEvidence(session, rec, adapter, event, { turnEndedResult });
      if (rec.state === 'uncertain' && ev?.consumed) {
        rec.state = 'consumed';
        rec.turn_ended = Boolean(ev.turn_ended);
        rec.fenced = !rec.turn_ended;
        if (ev.transcript_path) rec.transcript_path = ev.transcript_path;
        if (rec.turn_ended) delete rec.text;
        rec.updated_at = new Date().toISOString();
        changed = true;
      } else if (rec.state === 'consumed' && !rec.turn_ended && ev?.consumed && ev?.turn_ended) {
        rec.turn_ended = true;
        rec.fenced = false;
        delete rec.text;
        rec.updated_at = new Date().toISOString();
        changed = true;
      }
    }
    return changed;
  }
  async submitFollowUpdate(name, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid submit body');
    const submitId = input.submit_id;
    const text = input.text;
    const sessionInstance = input.session_instance;
    const paneGeneration = input.pane_generation;
    const account = input.account;
    if (typeof submitId !== 'string' || !submitId) die('submit_id required');
    if (typeof text !== 'string' || !text) die('text required');
    if (text.split(/\r?\n/, 1)[0] !== `[wc:follow-update ${submitId}]`) die('follow_update text must start with [wc:follow-update <submit_id>]');
    if (typeof sessionInstance !== 'string' || !sessionInstance) die('session_instance required');
    if (!Number.isInteger(paneGeneration) || paneGeneration < 1) die('pane_generation required');
    if (typeof account !== 'string' || !account) die('account required');
    if (input.mid_turn === true || input.restart_context === true) die('invalid follow_update options');

    const normalizeText = value => String(value || '').replace(/\r\n?/g, '\n').trim();
    const proofDigest = textDigest(normalizeText(text));
    const followUpdateDelegated = Boolean(input.follow_update_delegated);
    const followUpdate = { session_instance: sessionInstance, pane_generation: paneGeneration, account, textDigest: textDigest(text), proofDigest, follow_update_delegated: followUpdateDelegated };
    let followRec = null;

    return this.runSubmit(name, text, {
      submitId,
      followUpdate,
      validateLocked: (session) => {
        if (session.project_lead !== true) throw Object.assign(new Error('follow_update is only supported for project leads'), { status: 403 });
        if (!Number.isInteger(session.follow_update_protocol) || session.follow_update_protocol < 1) {
          throw Object.assign(new Error('session does not support follow_update_protocol'), { status: 409 });
        }
        if (followUpdateDelegated && session.follow_update_protocol < 2) {
          throw Object.assign(new Error('session does not support delegated follow_update_protocol v2'), { status: 409 });
        }
        const defaultAcct = defaultAccount(session.cli);
        if (sessionInstance !== session.session_instance || paneGeneration !== (session.pane_generation || 1) || account !== (session.account || defaultAcct)) {
          throw Object.assign(new Error('stale pane identity'), { status: 409 });
        }
        if (session.prompt_open) throw Object.assign(new Error('session is not idle'), { status: 409 });
      },
      prepareLocked: async (session, adapter, context) => {
        await this.pruneHistoricalProtectedSubmits(session, adapter);
        if (session.prompt_open || session.turn_active || Object.keys(session.protected_submits || {}).length > 0 || session.managed_turn?.in_flight) {
          throw Object.assign(new Error('session is not idle'), { status: 409 });
        }
        const pane = this.pane(name, false, 0, context.physical.target);
        if (adapter?.promptText?.(pane) || adapter?.observeTerminalState?.(session, pane)?.focus === 'prompt') {
          throw Object.assign(new Error('permission prompt open'), { status: 409 });
        }
        if (adapter?.observeTerminalState?.(session, pane)?.run?.active === true) {
          throw Object.assign(new Error('session is not idle'), { status: 409 });
        }
        if (typeof adapter?.idleTurnState === 'function') {
          const st = await adapter.idleTurnState(session, pane);
          if (st?.state === 'busy') throw Object.assign(new Error('session is not idle'), { status: 409 });
        }
        if (!session.source_transcript && typeof adapter?.findTranscript === 'function') {
          try { session.source_transcript = await adapter.findTranscript(session, session.account_dir) || null; } catch {}
        }
        const baseline = adapter?.submitBaseline ? adapter.submitBaseline(session, pane, { midTurn: false }) : null;
        const boundary = typeof adapter?.leadInputBoundary === 'function' ? await adapter.leadInputBoundary(session, pane) : null;
        const prior = session.follow_updates?.[submitId] || null;
        const now = new Date().toISOString();
        session.follow_updates ||= {};
        followRec = session.follow_updates[submitId] = {
          id: submitId,
          follow_update_delegated: followUpdateDelegated,
          attempt_id: prior?.attempt_id || crypto.randomUUID(),
          session_instance: session.session_instance,
          pane_generation: session.pane_generation || 1,
          account: session.account || defaultAccount(session.cli),
          cli: session.cli,
          cli_session_id: session.cli_session_id || null,
          account_dir: session.account_dir || null,
          transcript_path: session.source_transcript || null,
          text_digest: followUpdate.textDigest,
          proof_digest: proofDigest,
          text,
          state: 'uncertain',
          turn_ended: false,
          fenced: true,
          paste_attempted: false,
          enter_attempted: false,
          baseline,
          boundary,
          protected_boundary: null,
          attempt_end_seq: session.turn_end_seq || 0,
          attempt_forwarded_end_seq: session.forwarded_turn_end_seq || 0,
          created_at: prior?.created_at || now,
          updated_at: now,
        };
        // Persist binding and fence before paste.
        await this.persistSessions();
        return { followRec, baseline };
      },
      finishLocked: async (session, prep, result, error, helpers) => {
        const rec = prep?.followRec || session.follow_updates?.[submitId];
        if (!rec) return result;
        if (error) {
          if (rec.state === 'uncertain') {
            let dropped = !rec.paste_attempted;
            if (!dropped && !rec.enter_attempted && error.message === 'tmux submit failed' && typeof adapters[session.cli]?.submitCheck === 'function' && prep?.baseline) {
              try {
                const physical = this.legacySubmitPane(session);
                const verdict = await adapters[session.cli].submitCheck(session, this.pane(name, false, 0, physical.target), prep.baseline, text, { midTurn: false });
                if (verdict === 'dropped') dropped = true;
              } catch {}
            }
            if (dropped) {
              rec.state = 'no_effect';
              rec.fenced = false;
              delete rec.text;
              rec.updated_at = new Date().toISOString();
              helpers?.removeIntent?.();
              await this.persistSessions();
            }
          }
          return result;
        }
        const ev = helpers?.followEvidence;
        if (ev?.consumed) {
          rec.state = 'consumed';
          rec.turn_ended = Boolean(ev.turn_ended);
          rec.fenced = !rec.turn_ended;
          if (ev.transcript_path) rec.transcript_path = ev.transcript_path;
          if (rec.turn_ended) delete rec.text;
          if (!rec.turn_ended) session.turn_active = true;
          helpers?.removeIntent?.();
        } else if (helpers?.followDropped) {
          rec.state = 'no_effect';
          rec.fenced = false;
          delete rec.text;
          helpers?.removeIntent?.();
        } else {
          rec.state = 'uncertain';
          rec.turn_ended = false;
          rec.fenced = true;
          if (helpers?.intent) {
            helpers.intent.state = 'uncertain';
            helpers.intent.acknowledged = true;
          }
        }
        rec.updated_at = new Date().toISOString();
        await this.persistSessions();
        return this.followUpdateResponse(rec);
      },
    });
  }
  async submit(name, text, { allowStarting = false, submitId = null, midTurn = false, restartContext = false } = {}) {
    return this.runSubmit(name, text, {
      allowStarting, submitId, midTurn, restartContext,
      prepareLocked: session => session.managed_turn && this.withHookLock(name, async () => {
        if (invalidateManagedTurn(session, midTurn ? 'send_now' : 'legacy_submit')) await this.persistSessions();
      }),
    });
  }
  async managedSubmit(name, input) {
    return managedSubmit(this, name, input, { adapters });
  }
  async managedRecover(name, input) {
    return managedRecover(this, name, input, { adapters, defaultAccount, limitedUntil });
  }
  async prepareStructuredCompletion(session, evidence, options) {
    return prepareStructuredCompletion(this, session, evidence, { adapter: adapters[session.cli], defaultAccount, ...options });
  }
  async pollStructuredHooks() {
    return pollStructuredHooks(this, adapters, defaultAccount);
  }
  async runSubmit(name, text, {
    allowStarting = false, submitId, midTurn = false, includeTurnEndSeq = false, restartContext = false,
    followUpdate = null, prepareLocked, finishLocked, validateLocked,
  }) {
    this.submitting ||= new Set();
    this.legacySubmitClaims ||= new Map();
    this.idleSince ||= new Map();
    this.pendingPastes ||= new Map();
    this.pendingPasteMeta ||= new Map();
    this.acceptedSubmits ||= new Map();
    if (restartContext && !submitId) die('submit_id required for restart_context');
    if (typeof submitId !== 'string' || !submitId) submitId = null;
    const session = this.managed(name), adapter = adapters[session.cli];
    if (session.transport === 'native') die('use native lead input');
    const binding = submitBinding(session);
    const protectedSubmit = !allowStarting && isProtectedSubmit(session, adapter);
    let trackingId = submitId || crypto.randomUUID();
    const keepSeq = midTurn || includeTurnEndSeq;
    let physical, baseline, intent, prep, managedGeneration, guardedResume;
    let takeoverStamp, needsEmptyComposer = false, claimed = false;
    const stamp = () => session.typing_takeover?.stamp;
    const assertLive = (admitting = false) => {
      if (this.sessions[name] !== session || !sameSubmitBinding(session, binding)) throw Object.assign(new Error('session is not ready'), { status: 409 });
      // A fenced sender must not retry on a transient readiness change.
      if (admitting && !allowStarting) this.assertSuccessionInput(session);
      if (session.end_reason) throw Object.assign(new Error(session.end_reason), { status: 409 });
      if (this.protectedReadiness?.has(session) || session.active_switch || session.archived_pending ||
          !(allowStarting ? ['starting', 'stuck'].includes(session.status) : session.status === 'ready'))
        throw Object.assign(new Error('session is not ready'), { status: 409 });
    };
    const assertAdmitted = () => {
      assertLive(true);
      this.assertSuccessionOpen(session.thread_id);
      if (session.compacting) throw Object.assign(new Error('session is compacting'), { status: 409 });
      if (!allowStarting) {
        if (session.lead_input?.enrolled) throw Object.assign(new Error('session is enrolled in lead-input'), { status: 409 });
        if (leadInput.isFollowUpdateFenced(session, followUpdate && submitId ? { excludeId: submitId } : undefined)) throw Object.assign(new Error('session is fenced by follow update'), { status: 409 });
      }
    };
    const assertWritable = () => {
      assertAdmitted();
      this.typing.assertUnattended(session);
    };
    const assertAttempt = () => {
      if (!allowStarting) {
        const current = this.legacySubmitPane(session);
        if (current.target !== physical.target || current.server !== physical.server || stamp() !== takeoverStamp) {
          throw Object.assign(new Error('session pane changed during submission'), { status: 409 });
        }
        if ((prep?.generation && session.managed_turn?.generation !== prep.generation) ||
            (intent && legacyAttempt(session, intent.id) !== intent)) {
          throw Object.assign(new Error('submission attempt changed'), { status: 409 });
        }
      }
    };
    const assertTarget = () => {
      assertWritable();
      assertAttempt();
      if ((prep?.generation || prep?.guardedResume) && session.managed_turn?.invalidated) {
        throw Object.assign(new Error('managed turn guard superseded'), { status: 409 });
      }
    };
    const transferResult = () => intent?.state === 'terminal_transferred' ? legacyTransferResult(intent) : null;
    const removeIntent = () => {
      if (intent) this.dropLegacyAttempt(session, intent.id);
    };
    const recordAccepted = (turnEndSeq, proven) => {
      if (protectedSubmit || guardedResume) {
        const record = session.accepted_submits?.[trackingId];
        recordSessionSubmit(session, trackingId, { ...(session.hook_transport === 'structured-stop' ? record : {}), id: trackingId, state: record?.state || 'running', accepted: true, turnEndSeq: keepSeq ? turnEndSeq : null, ...(managedGeneration ? { generation: managedGeneration } : {}), ...(record?.provider_turn_id ? { provider_turn_id: record.provider_turn_id } : {}), at: new Date().toISOString() });
      }
      if (!submitId) return;
      if (!this.acceptedSubmits.has(name)) this.acceptedSubmits.set(name, new Map());
      const ids = this.acceptedSubmits.get(name); ids.set(submitId, { turnEndSeq: keepSeq ? turnEndSeq : null, ...(managedGeneration ? { generation: managedGeneration } : {}), ...(proven ? { provenDigest: textDigest(text) } : {}) });
      if (ids.size > 20) ids.delete(ids.keys().next().value);
    };
    const captureProtectedBoundary = async () => {
      if (!protectedSubmit) return;
      const managed = managedGeneration && session.managed_turn?.generation === managedGeneration ? session.managed_turn.scan : null;
      await adapter.submissionBoundary(session, text, trackingId, managed);
      session.protected_submits ||= {};
      if (session.protected_submit) session.protected_submits[trackingId] = JSON.parse(json(session.protected_submit));
      recordSessionSubmit(session, trackingId, { id: trackingId, state: 'running', accepted: false, turnEndSeq: keepSeq ? attemptEndSeq : null, ...(managedGeneration ? { generation: managedGeneration } : {}), at: new Date().toISOString() });
      await this.persistSessions();
      const createdAt = session.protected_submit?.created_at;
      const createdAtMs = typeof createdAt === 'number'
        ? (Number.isFinite(createdAt) ? createdAt : NaN)
        : (typeof createdAt === 'string' ? Date.parse(createdAt) : NaN);
      if (Number.isFinite(createdAtMs)) {
        while (Date.now() <= createdAtMs) await new Promise(resolve => setTimeout(resolve, 1));
      }
    };
    let attemptEndSeq = session.turn_end_seq || 0;
    let attemptForwardedEndSeq = session.forwarded_turn_end_seq || 0;
    const sendEnter = async () => {
      assertTarget();
      const previous = protectedSubmit ? {
        boundary: session.protected_submit,
        tracked: session.protected_submits?.[trackingId],
        receipt: session.accepted_submits?.[trackingId],
      } : null;
      this.preparingSubmitEnter ||= new WeakMap();
      if (protectedSubmit) this.preparingSubmitEnter.set(session, trackingId);
      try {
        await captureProtectedBoundary();
        if (followUpdate && prep?.followRec) {
          prep.followRec.enter_attempted = true;
          if (protectedSubmit && session.protected_submit) {
            prep.followRec.protected_boundary = JSON.parse(json(session.protected_submit));
          }
          prep.followRec.updated_at = new Date().toISOString();
          await this.persistSessions();
        }
        attemptForwardedEndSeq = session.forwarded_turn_end_seq || 0;
        let refused;
        try { assertTarget(); } catch (error) { refused = error; }
        if (!refused && this.tmux(['send-keys', '-t', physical.target, 'Enter']).ok) return;
        if (protectedSubmit && trackingId) {
          if (previous.receipt) session.accepted_submits[trackingId] = previous.receipt;
          else delete session.accepted_submits[trackingId];
          if (previous.tracked) session.protected_submits[trackingId] = previous.tracked;
          else delete session.protected_submits[trackingId];
          if (previous.boundary) session.protected_submit = previous.boundary;
          else delete session.protected_submit;
          await this.persistSessions();
        }
        throw refused || Object.assign(new Error('tmux submit failed'), { status: 409 });
      } finally {
        if (protectedSubmit) this.preparingSubmitEnter.delete(session);
      }
    };
    // Completion hooks must see the earlier protected receipt until Enter
    // succeeds or the prepared receipt is rolled back. Archive uses its own fence.
    const enter = () => protectedSubmit ? this.withHookLock(name, sendEnter) : sendEnter();
    const hasOwnPaste = typeof adapter?.observeTerminalState === 'function';
    const observeLegacy = () => {
      const pane = this.pane(name, false, 0, physical.target);
      return ownPaste.normalize(adapter.observeTerminalState(session, pane), pane);
    };
    const stageWrite = async (paste) => {
      assertTarget();
      if (paste) {
        if (hasOwnPaste) {
          await this.dismissSafeOverlay(session, physical.target);
          assertTarget();
          const settledRes = await ownPaste.settled(observeLegacy, {
            settleMs: this.handoffSettleMs,
            pollMs: this.pastePollMs,
            sendNow: midTurn,
          });
          if (!settledRes.ok) {
            throw Object.assign(new Error(`session terminal is not ready: ${settledRes.detail || settledRes.reason}`), {
              status: 409,
              reason: 'not_ready',
              detail: settledRes.detail,
            });
          }
          assertTarget();
        }
        const buffer = `wc-${crypto.randomUUID()}`;
        const previouslyWritten = Boolean(intent);
        let attemptedPaste = false;
        if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: text }).ok) throw Object.assign(new Error('tmux buffer failed'), { status: 409 });
        try {
          if (!allowStarting) {
            if (!intent) {
              intent = { id: trackingId, attempt_id: crypto.randomUUID(), anonymous: !submitId, text, ...binding, ...physical };
              (session.legacy_submit_attempts ||= []).push(intent);
            }
            claim.intent = intent;
            intent.state = 'pending';
            intent.transcript_offset = baseline?.transcriptSize ?? null;
            await this.persistSessions();
          }
          assertTarget();
          if (needsEmptyComposer) this.assertLegacyComposer(session, adapter, physical.target);
          attemptedPaste = true;
          if (followUpdate && prep?.followRec) {
            prep.followRec.paste_attempted = true;
            prep.followRec.updated_at = new Date().toISOString();
          }
          if (allowStarting) {
            const meta = this.pendingPasteMeta.get(name);
            if (meta && meta.text === text && meta.awaitingRepaste) {
              meta.awaitingRepaste = false;
              meta.repasted = true;
            }
          }
          if (!this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', physical.target]).ok) throw Object.assign(new Error('tmux submit failed'), { status: 409 });
        } catch (error) {
          this.tmux(['delete-buffer', '-b', buffer]);
          if (intent && !previouslyWritten && !attemptedPaste) {
            removeIntent();
            await this.persistSessions();
          }
          if (previouslyWritten && error.code === 'typing_draft') throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
          throw error;
        }
        if (hasOwnPaste) {
          const landedRes = await ownPaste.pasteLanded(observeLegacy, {
            timeoutMs: this.pasteLandTimeoutMs,
            stableMs: this.pasteStableMs,
            pollMs: this.pastePollMs,
          });
          if (!landedRes.landed) {
            if (allowStarting) {
              this.pendingPastes.set(name, text);
              const existingMeta = this.pendingPasteMeta.get(name);
              if (!existingMeta || existingMeta.text !== text) {
                this.pendingPasteMeta.set(name, { text, firstUnconfirmedAt: Date.now(), repasted: false, awaitingRepaste: false });
              }
            }
            throw Object.assign(new Error('paste_unconfirmed'), {
              status: 503,
              code: 'paste_unconfirmed',
              reason: 'paste_unconfirmed',
            });
          }
        } else if ((this.pasteSettleMs ?? 50) > 0) {
          await new Promise(resolve => setTimeout(resolve, this.pasteSettleMs ?? 50));
        }
      } else {
        if (intent) {
          claim.intent = intent;
          intent.state = 'pending';
          await this.persistSessions();
        }
        if (hasOwnPaste && allowStarting && this.pendingPastes.get(name) === text) {
          const landedRes = await ownPaste.pasteLanded(observeLegacy, {
            timeoutMs: this.pasteLandTimeoutMs,
            stableMs: this.pasteStableMs,
            pollMs: this.pastePollMs,
          });
          if (!landedRes.landed) {
            const obs = landedRes.observation;
            const droppedEmpty = Boolean(
              obs && obs.empty && obs.focused && !obs.overlay && !obs.paste_indicator &&
              !obs.working && !session.turn_active && (session.turn_end_seq || 0) === attemptEndSeq
            );
            const meta = this.pendingPasteMeta.get(name);
            if (droppedEmpty && (!meta || (meta.text === text && !meta.repasted))) {
              this.pendingPastes.delete(name);
              if (meta) {
                meta.awaitingRepaste = true;
              } else {
                this.pendingPasteMeta.set(name, { text, firstUnconfirmedAt: Date.now(), repasted: false, awaitingRepaste: true });
              }
            } else {
              this.pendingPastes.set(name, text);
            }
            throw Object.assign(new Error('paste_unconfirmed'), {
              status: 503,
              code: 'paste_unconfirmed',
              reason: 'paste_unconfirmed',
            });
          }
        }
      }
      attemptEndSeq = session.turn_end_seq || 0;
      try { await enter(); } catch (error) {
        this.pendingPastes.set(name, text);
        if (intent && error.message === 'tmux submit failed') {
          intent.state = 'pending_enter';
          await this.persistSessions();
        }
        throw error;
      }
    };
    const finishAccepted = async (transcriptOffset = null, proven = false) => {
      if (session.idle_backstop) session.idle_backstop.submitted_since = true;
      this.pendingPastes.delete(name);
      this.pendingPasteMeta.delete(name);
      recordAccepted(attemptEndSeq, proven);
      if (session.project_lead && submitId && proven && !midTurn && (session.turn_end_seq || 0) === attemptEndSeq) {
        session.memory_active_submit = { submit_id: submitId, turn_end_seq: attemptEndSeq, forwarded_turn_end_seq: attemptForwardedEndSeq, ...binding, physical, takeover: JSON.stringify(session.typing_takeover ?? null) };
      }
      if (intent) {
        if (proven || (!submitId && !protectedSubmit) || ['done', 'aborted'].includes(session.accepted_submits?.[trackingId]?.state)) removeIntent();
        else {
          intent.state = 'uncertain';
          intent.acknowledged = true;
          intent.turnEndSeq = keepSeq ? attemptEndSeq : null;
          if (managedGeneration) intent.generation = managedGeneration;
        }
      }
      if (restartContext) {
        const currentForwarded = session.forwarded_turn_end_seq || 0;
        const endedDuringSubmit = currentForwarded > attemptForwardedEndSeq;
        session.restart_submit = {
          submit_id: submitId,
          turn_start_seq: attemptForwardedEndSeq,
          turn_end_seq: endedDuringSubmit ? currentForwarded : null,
        };
        if (!endedDuringSubmit) {
          session.turn_active = true;
          if (transcriptOffset !== null) session.turn_transcript_offset = transcriptOffset;
        }
        await this.persistSessions();
        return {
          ok: true,
          ...(proven ? submitEvidence(submitId) : {}),
          turn_start_seq: attemptForwardedEndSeq,
          ...(endedDuringSubmit ? { turn_end_seq: currentForwarded } : {}),
        };
      }
      if ((session.turn_end_seq || 0) === attemptEndSeq) {
        session.turn_active = true;
        if (transcriptOffset !== null) session.turn_transcript_offset = transcriptOffset;
      }
      if ((session.turn_end_seq || 0) === attemptEndSeq || protectedSubmit || guardedResume || intent) await this.persistSessions();
      return {
        ok: true,
        ...(proven ? submitEvidence(submitId) : {}),
        ...(keepSeq ? { turn_end_seq: attemptEndSeq } : {}),
        ...(protectedSubmit ? { submission: { id: trackingId, state: session.accepted_submits?.[trackingId]?.state || 'running' } } : {}),
      };
    };
    const releaseClaim = () => {
      if (this.legacySubmitClaims.get(name) === claim) {
        this.legacySubmitClaims.delete(name);
        this.submitting.delete(name);
      }
    };
    const claim = { session, binding, submitId };
    const settle = async (result, error, finishHelpers = null) => {
      try {
        if (this.sessions[name] === session && sameSubmitBinding(session, binding) && this.legacySubmitClaims.get(name) === claim) {
          result = await finishLocked?.(session, prep, result, error, finishHelpers || { intent, removeIntent }) ?? result;
        }
        if (error) throw error;
        return result;
      } finally { releaseClaim(); }
    };

    // Recover retained and preexisting protected receipts outside the terminal mutation lock.
    const retainedFollow = followUpdate && submitId && !session.follow_updates?.[submitId]
      ? await this.retainedFollowUpdate(name, submitId)
      : null;
    const retained = !followUpdate && submitId && !legacyAttempt(session, submitId) && await this.retainedLegacySubmit(name, submitId);
    if (!followUpdate && submitId && !this.legacySubmitClaims.has(name) && session.accepted_submits?.[submitId]?.accepted === false && legacyAttempt(session, submitId)?.state !== 'terminal_transferred') {
      await this.getSubmissionStatus(name, submitId);
    }
    try {
      const first = await this.withSessionLock(name, async () => {
        if (await this.isWatchedSubmitId(session, submitId)) throw Object.assign(new Error('message start identity reserved'), { status: 409 });
        const previous = legacyAttempt(session, submitId);
        if (!followUpdate) {
          if (previous?.state === 'terminal_transferred') return legacyTransferResult(previous);
          if (!previous && retained?.state === 'terminal_transferred') return legacyTransferResult(retained);
        }
        if (followUpdate) {
          const priorFollow = session.follow_updates?.[submitId] || (retainedFollow && retainedFollow.session_instance === followUpdate.session_instance ? retainedFollow : null);
          if (priorFollow) {
            if (priorFollow.session_instance !== followUpdate.session_instance ||
                priorFollow.pane_generation !== followUpdate.pane_generation ||
                priorFollow.account !== followUpdate.account ||
                priorFollow.text_digest !== followUpdate.textDigest ||
                Boolean(priorFollow.follow_update_delegated) !== Boolean(followUpdate.follow_update_delegated)) {
              throw Object.assign(new Error('follow_update attempt mismatch'), { status: 409 });
            }
            if (priorFollow.state === 'uncertain' || (priorFollow.state === 'consumed' && !priorFollow.turn_ended)) {
              const ev = await this.checkFollowUpdateEvidence(session, priorFollow, adapter);
              if (priorFollow.state === 'uncertain' && ev?.consumed) {
                priorFollow.state = 'consumed';
                priorFollow.turn_ended = Boolean(ev.turn_ended);
                priorFollow.fenced = !priorFollow.turn_ended;
                if (ev.transcript_path) priorFollow.transcript_path = ev.transcript_path;
                if (priorFollow.turn_ended) delete priorFollow.text;
                priorFollow.updated_at = new Date().toISOString();
              } else if (priorFollow.state === 'consumed' && !priorFollow.turn_ended && ev?.consumed && ev?.turn_ended) {
                priorFollow.turn_ended = true;
                priorFollow.fenced = false;
                delete priorFollow.text;
                priorFollow.updated_at = new Date().toISOString();
              }
              if (session.follow_updates?.[submitId] === priorFollow) await this.persistSessions();
              else await this.updateRetainedFollowUpdate(name, priorFollow);
            }
            if (priorFollow.state === 'consumed' || priorFollow.state === 'uncertain') {
              return this.followUpdateResponse(priorFollow, { duplicate: true });
            }
          }
        }
        assertAdmitted();
        validateLocked?.(session, adapter);
        if (!followUpdate) {
          if (restartContext && session.restart_submit?.submit_id === submitId) {
            return {
              ok: true, duplicate: true, turn_start_seq: session.restart_submit.turn_start_seq,
              ...(Number.isInteger(session.restart_submit.turn_end_seq) ? { turn_end_seq: session.restart_submit.turn_end_seq } : {}),
            };
          }
          const persisted = submitId && Object.hasOwn(session.accepted_submits || {}, submitId) ? session.accepted_submits[submitId] : null;
          const cached = submitId && this.acceptedSubmits.get(name)?.get(submitId);
          const saved = (persisted?.accepted ? persisted : null) || cached || (previous?.acknowledged ? previous : null);
          if (saved) return {
            ok: true, duplicate: true,
            ...(cached?.provenDigest === textDigest(text) ? submitEvidence(submitId) : {}),
            ...(keepSeq && Number.isInteger(saved.turnEndSeq) ? { turn_end_seq: saved.turnEndSeq } : {}),
            ...(saved.generation ? { generation: saved.generation } : {}),
            ...(protectedSubmit ? { submission: { id: submitId, state: saved.state === 'uncertain' ? 'running' : saved.state || 'running' } } : {}),
          };
        }
        if (!allowStarting) this.typing.assertUnattended(session);
        if (!followUpdate && retained && !previous) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
        if (this.legacySubmitClaims.has(name)) throw Object.assign(new Error('submission is being verified'), { status: 503 });
        physical = allowStarting ? { target: name, server: null } : this.legacySubmitPane(session);
        takeoverStamp = stamp();
        needsEmptyComposer = this.typing.hasTakenOver(session);
        // The first message is checked right before its paste, once startup overlays are gone.
        if (needsEmptyComposer && !allowStarting) this.assertLegacyComposer(session, adapter, physical.target);
        if (adapter?.submitBaseline && adapter?.submitCheck) baseline = adapter.submitBaseline(session, this.pane(name, false, 0, physical.target), { midTurn });
        // Only the exact stored draft can resume by Enter. The anonymous
        // compatibility retry is limited to the same live pre-takeover pane.
        const isFollowRetry = Boolean(followUpdate && session.follow_updates?.[submitId]?.state === 'no_effect');
        const pending = isFollowRetry ? null : (previous || (!submitId && !takeoverStamp && session.legacy_submit_attempts?.findLast(item =>
          item.anonymous && item.text === text && item.state === 'pending_enter')));
        const resume = Boolean(!isFollowRetry && pending?.state === 'pending_enter' && pending.text === text && sameSubmitBinding(session, pending) &&
          pending.server === physical.server && pending.target === physical.target && !takeoverStamp && baseline?.hasPendingText);
        if (!isFollowRetry && previous && !resume) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
        if (resume) { intent = pending; trackingId = intent.id; }
        this.legacySubmitClaims.set(name, claim);
        this.submitting.add(name);
        claimed = true;
        this.idleSince.delete(name);
        try {
          prep = await prepareLocked?.(session, adapter, { physical });
          if (prep && 'baseline' in prep) baseline = prep.baseline;
          managedGeneration = prep?.generation;
          guardedResume = prep?.guardedResume;
          attemptEndSeq = session.turn_end_seq || 0;
          attemptForwardedEndSeq = session.forwarded_turn_end_seq || 0;
          if (session.project_lead) delete session.memory_active_submit;
          await stageWrite(!(resume || (allowStarting && this.pendingPastes.get(name) === text && (baseline?.hasPendingText || hasOwnPaste))));
          if (!baseline) {
            if (allowStarting && adapter?.retryStartupEnter) this.retryPiStartupEnter(session);
            if (followUpdate) {
              const followEv = await this.checkFollowUpdateEvidence(session, prep?.followRec, adapter);
              return settle(null, null, { followEvidence: followEv, intent, removeIntent });
            }
            return settle(await finishAccepted());
          }
        } catch (error) { return settle(null, error); }
        return null;
      });
      if (first) return first;

      for (let attempt = 0; attempt <= (this.submitMaxRetries ?? 2); attempt++) {
        const deadline = Date.now() + (this.submitVerifyTimeoutMs ?? 1000);
        let verdict;
        let followEv = null;
        do {
          if (transferResult()) break;
          assertLive();
          if (followUpdate) {
            followEv = await this.checkFollowUpdateEvidence(session, prep?.followRec, adapter);
            if (followEv?.consumed) { verdict = 'accepted'; break; }
          } else if (!midTurn && (session.turn_end_seq || 0) !== attemptEndSeq) {
            verdict = 'accepted';
            break;
          }
          verdict = await adapter.submitCheck(session, this.pane(name, false, 0, physical.target), baseline, text, { midTurn });
          if (followUpdate ? verdict === 'dropped' : (verdict === 'accepted' || transferResult())) break;
          if (Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, Math.min(this.submitVerifyPollMs ?? 100, Math.max(0, deadline - Date.now()))));
        } while (Date.now() < deadline);
        if (followUpdate && !followEv?.consumed) {
          followEv = await this.checkFollowUpdateEvidence(session, prep?.followRec, adapter);
        }
        const accepted = followUpdate ? Boolean(followEv?.consumed) : (verdict === 'accepted' || verdict === 'inconclusive');
        const proven = !transferResult() && accepted && Boolean(submitId) && (followUpdate ? true : await adapter.submitEvidence?.(session, baseline, text) === true);
        const result = await this.withSessionLock(name, async () => {
          if (transferResult()) return settle(transferResult());
          assertLive();
          if (this.legacySubmitClaims.get(name) !== claim) throw Object.assign(new Error('submission claim ended'), { status: 409 });
          assertAttempt();
          if (followUpdate) {
            if (followEv?.consumed) {
              return settle(null, null, { followEvidence: followEv, intent, removeIntent });
            }
            if (verdict === 'dropped') {
              if (attempt < (this.submitMaxRetries ?? 2)) {
                if (this.typing.isActive(session)) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
                await stageWrite(true);
                return null;
              }
              this.pendingPastes.delete(name);
              this.pendingPasteMeta.delete(name);
              return settle(null, null, { followDropped: true, intent, removeIntent });
            }
            if (verdict === 'pending-enter' && attempt < (this.submitMaxRetries ?? 2)) {
              if (intent) {
                intent.state = 'pending_enter';
                this.pendingPastes.set(name, text);
                await this.persistSessions();
              }
              if (this.typing.isActive(session)) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
              await stageWrite(false);
              return null;
            }
            this.pendingPastes.delete(name);
            this.pendingPasteMeta.delete(name);
            return settle(null, null, { intent, removeIntent });
          }
          if (accepted) return settle(await finishAccepted(baseline.transcriptSize ?? 0, proven));
          if (allowStarting && stamp() !== takeoverStamp) throw Object.assign(new Error('someone typed during startup'), { status: 409 });
          if (intent && verdict === 'pending-enter') {
            intent.state = 'pending_enter';
            this.pendingPastes.set(name, text);
            await this.persistSessions();
          }
          if (attempt < (this.submitMaxRetries ?? 2)) {
            if (!allowStarting && this.typing.isActive(session)) throw Object.assign(new Error('submission outcome is uncertain'), { status: 503 });
            try {
              if (verdict === 'pending-enter' || verdict === 'dropped') await stageWrite(verdict === 'dropped');
            } catch (error) {
              // The turn can start just after a 'dropped' verdict. Nothing was re-pasted, so
              // check the first paste again rather than leave it looking unsent.
              if (verdict !== 'dropped' || error.reason !== 'not_ready' || error.detail !== 'working') throw error;
            }
            return null;
          }
          if (allowStarting && verdict === 'pending-enter') this.pendingPastes.set(name, text);
          if (verdict !== 'pending-enter') {
            this.pendingPastes.delete(name);
            this.pendingPasteMeta.delete(name);
          }
          if (intent && verdict === 'dropped') {
            removeIntent();
            await this.persistSessions();
          }
          throw Object.assign(new Error('session did not accept submitted message'), { status: 503 });
        });
        if (result) return result;
      }
    } catch (error) {
      if (!claimed || this.legacySubmitClaims.get(name) !== claim) {
        if (transferResult()) return transferResult();
        throw error;
      }
      return this.withSessionLock(name, () => transferResult() ? settle(transferResult()) : settle(null, error));
    } finally {
      if (claimed) releaseClaim();
    }
  }
  async getSubmissionStatus(name, id, { followUpdate = false } = {}) {
    const session = this.sessions[name] ? this.managed(name) : null;
    const followRec = session?.follow_updates?.[id] || null;
    if (followRec) {
      const adapter = adapters[session.cli];
      if (followRec.state === 'uncertain' || (followRec.state === 'consumed' && !followRec.turn_ended)) {
        const ev = await this.checkFollowUpdateEvidence(session, followRec, adapter);
        await this.withSessionLock(name, async () => {
          if (this.sessions[name] !== session || session.follow_updates?.[id] !== followRec) return;
          if (followRec.state === 'uncertain') {
            if (ev?.consumed) {
              followRec.state = 'consumed';
              followRec.turn_ended = Boolean(ev.turn_ended);
              followRec.fenced = !followRec.turn_ended;
              if (ev.transcript_path) followRec.transcript_path = ev.transcript_path;
              if (followRec.turn_ended) delete followRec.text;
              followRec.updated_at = new Date().toISOString();
              await this.persistSessions();
            } else if (session.status === 'stopped' && !followRec.enter_attempted && !followRec.paste_attempted) {
              followRec.state = 'no_effect';
              followRec.fenced = false;
              delete followRec.text;
              followRec.updated_at = new Date().toISOString();
              await this.persistSessions();
            }
          } else if (followRec.state === 'consumed' && !followRec.turn_ended && ev?.consumed && ev?.turn_ended) {
            followRec.turn_ended = true;
            followRec.fenced = false;
            delete followRec.text;
            followRec.updated_at = new Date().toISOString();
            await this.persistSessions();
          }
        });
      }
      return this.followUpdateResponse(followRec, { includeOk: false });
    }
    const retainedFollow = await this.retainedFollowUpdate(name, id);
    if (retainedFollow) {
      if (retainedFollow.state === 'uncertain' || (retainedFollow.state === 'consumed' && !retainedFollow.turn_ended)) {
        const sourceView = {
          name,
          cli: retainedFollow.cli,
          cli_session_id: retainedFollow.cli_session_id,
          account_dir: retainedFollow.account_dir,
          source_transcript: retainedFollow.transcript_path,
          session_instance: retainedFollow.session_instance,
          pane_generation: retainedFollow.pane_generation,
          account: retainedFollow.account,
          protected_submit: retainedFollow.protected_boundary || null,
        };
        const retainedAdapter = adapters[retainedFollow.cli];
        const ev = await this.checkFollowUpdateEvidence(sourceView, retainedFollow, retainedAdapter, null, { detached: true });
        let changed = false;
        if (retainedFollow.state === 'uncertain') {
          if (ev?.consumed) {
            retainedFollow.state = 'consumed';
            retainedFollow.turn_ended = Boolean(ev.turn_ended);
            retainedFollow.fenced = !retainedFollow.turn_ended;
            if (ev.transcript_path) retainedFollow.transcript_path = ev.transcript_path;
            if (retainedFollow.turn_ended) delete retainedFollow.text;
            retainedFollow.updated_at = new Date().toISOString();
            changed = true;
          } else if (!retainedFollow.enter_attempted && !retainedFollow.paste_attempted) {
            retainedFollow.state = 'no_effect';
            retainedFollow.fenced = false;
            delete retainedFollow.text;
            retainedFollow.updated_at = new Date().toISOString();
            changed = true;
          }
        } else if (retainedFollow.state === 'consumed' && !retainedFollow.turn_ended && ev?.consumed && ev?.turn_ended) {
          retainedFollow.turn_ended = true;
          retainedFollow.fenced = false;
          delete retainedFollow.text;
          retainedFollow.updated_at = new Date().toISOString();
          changed = true;
        }
        if (changed) await this.updateRetainedFollowUpdate(name, retainedFollow);
      }
      return this.followUpdateResponse(retainedFollow, { includeOk: false });
    }
    const attempt = session && legacyAttempt(session, id);
    if (attempt?.state === 'terminal_transferred') return { submission: legacySubmission(attempt) };
    const adapter = adapters[session?.cli];
    const receipt = () => Object.hasOwn(session?.accepted_submits || {}, id) ? session.accepted_submits[id]
      : (session?.protected_submit?.id === id ? session.protected_submit : null);
    const boundaryForId = () => (Object.hasOwn(session?.protected_submits || {}, id) ? session.protected_submits[id] : null)
      || (session?.protected_submit?.id === id ? session.protected_submit : null);
    const record = receipt();
    if (!record) {
      if (attempt) return { submission: legacySubmission(attempt) };
      const retained = await this.retainedLegacySubmit(name, id);
      if (retained) return { submission: legacySubmission(retained) };
      if (followUpdate) {
        return {
          id,
          submission: { id, state: 'unknown' },
          follow_update: { state: 'uncertain', turn_ended: false },
          ...(session ? {
            session_instance: session.session_instance,
            pane_generation: session.pane_generation || 1,
            account: session.account || defaultAccount(session.cli),
          } : {}),
        };
      }
      throw Object.assign(new Error('unknown submission'), { status: 404 });
    }
    const readStatus = (current = record) => ({
      submission: attempt?.state === 'terminal_transferred'
        ? legacySubmission(attempt)
        : { id, state: current?.accepted === false ? 'pending' : current?.state || 'running' },
    });
    if (['done', 'aborted'].includes(record.state)) return { submission: { id, state: record.state } };
    if (this.preparingSubmitEnter?.get(session) === id && record.accepted === false) return readStatus();
    const boundary = boundaryForId();
    if (typeof adapter?.submissionOutcome !== 'function' || !boundary) return readStatus();

    const binding = submitBinding(session);
    const startedStopped = session.status === 'stopped';
    const structured = session.hook_transport === 'structured-stop';
    const snapshot = JSON.stringify(boundary);
    const observed = { ...boundary };
    const outcome = await adapter.submissionOutcome({ ...session, protected_submit: observed });
    return this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const transferred = legacyAttempt(session, id);
      if (transferred?.state === 'terminal_transferred') return { submission: legacySubmission(transferred) };
      if (this.sessions[name] !== session || !sameSubmitBinding(session, binding) || (!startedStopped && session.status === 'stopped')) {
        return attempt ? { submission: legacySubmission(attempt) } : { submission: { id, state: 'unknown' } };
      }
      const current = receipt();
      if (['done', 'aborted'].includes(current?.state)) return { submission: { id, state: current.state } };
      if (current !== record || boundaryForId() !== boundary || JSON.stringify(boundary) !== snapshot) return readStatus(current);
      if (consumedStructuredSubmission(session, id, observed, outcome)) {
        await this.persistSessions();
        return { submission: { id, state: 'running' } };
      }
      if (!structured && outcome?.id === id && ['done', 'aborted'].includes(outcome.state)) {
        record.state = outcome.state;
        record.accepted = true;
        if (session.protected_submit?.id === id) session.protected_submit.state = outcome.state;
        if (session.protected_submits) delete session.protected_submits[id];
        if (!Object.keys(session.protected_submits || {}).length) session.turn_active = false;
        if (this.legacySubmitClaims?.get(name)?.submitId !== id) this.dropLegacyAttempt(session, id);
        await this.persistSessions();
        return { submission: { id, state: outcome.state } };
      }
      if (!structured && outcome?.id === id && outcome.consumed === true) {
        record.accepted = true;
        record.state = 'running';
        if (outcome.turn_id || observed.turn_id) record.provider_turn_id = outcome.turn_id || observed.turn_id;
        await this.persistSessions();
        return { submission: { id, state: 'running' } };
      }
      return readStatus();
    }));
  }
  rawLocked(session, keys) {
    const name = session.name;
    if (session.end_reason) throw Object.assign(new Error(session.end_reason), { status: 409 });
    if (session.compacting && !session.compacting.cancelling) throw Object.assign(new Error('session is compacting'), { status: 409 });
    let pre = null; const adapter = adapters[session.cli];
    if (!session.compacting && (keys === 'Enter' || keys === 'C-m') && session.status === 'ready' && adapter?.idleTurnState && adapter?.submitBaseline) {
      try { pre = adapter.submitBaseline(session, this.pane(name)); } catch {}
    }
    const result = this.tmux(['send-keys', '-t', name, keys], { person: true });
    if (!result.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
    if (keys === 'Enter' || keys === 'C-m') delete session.memory_active_submit;
    if (pre?.hasPendingText) {
      session.turn_active = true; session.turn_transcript_offset = pre.transcriptSize ?? 0; this.idleSince?.delete(name);
      this.persistSessions().catch(() => {});
    }
    return { ok: true, compacting: Boolean(session.compacting) };
  }
  raw(name, keys) {
    return this.rawLocked(this.managed(name), keys);
  }
  async rawKeys(name, keysOrRequest) {
    this.managed(name);
    const request = typeof keysOrRequest === 'string' ? { keys: keysOrRequest } : (keysOrRequest || {});
    const keys = String(request.keys || '');
    const relayState = { needed: false };
    try {
      return await this.withSessionLock(name, () => this.withHookLock(name, async () => {
        const current = this.managed(name);
        // Legacy key requests have no view identity and must not bypass a
        // different view's exclusive manual-typing ownership.
        this.typing.assertUnattended(current);
        if (current.idle_start || ['Enter', 'C-m', 'KP_Enter', 'C-j'].includes(keys)) this.assertSuccessionInput(current);
        if (this.closingThreads?.has(current.thread_id) || this.archivingThreads?.has(current.thread_id) || this.archivedThreads?.has(current.thread_id)) {
          throw Object.assign(new Error('thread is archiving'), { status: 409 });
        }
        if (isSessionEnrolled(current)) {
          const out = await this.leadTerminal.handleKeyLocked(current, request, relayState);
          return out.result;
        }
        const adapter = adapters[current.cli];
        if ((keys === 'Enter' || keys === 'C-m') && hasActiveManagedState(current) && typeof adapter?.managedTurnClassifyKey === 'function') {
          if (current.end_reason) throw Object.assign(new Error(current.end_reason), { status: 409 });
          if (current.compacting && !current.compacting.cancelling) throw Object.assign(new Error('session is compacting'), { status: 409 });
          let pane = null;
          try { pane = this.pane(name); } catch {}
          const classification = pane !== null && !current.compacting && current.status === 'ready'
            ? adapter.managedTurnClassifyKey(current, pane, keys)
            : 'unknown';
          let pre = null;
          if (classification !== 'noop' && !current.compacting && current.status === 'ready' && adapter?.idleTurnState && adapter?.submitBaseline) {
            try { pre = adapter.submitBaseline(current, pane ?? this.pane(name)); } catch {}
          }
          const result = this.tmux(['send-keys', '-t', name, keys], { person: true });
          if (!result.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
          if (classification === 'noop') {
            return { ok: true, compacting: Boolean(current.compacting), noop: true };
          }
          let changed = invalidateManagedTurn(current, 'browser_enter');
          if (pre?.hasPendingText) {
            current.turn_active = true;
            current.turn_transcript_offset = pre.transcriptSize ?? 0;
            this.idleSince?.delete(name);
            changed = true;
          }
          if (changed) await this.persistSessions();
          return { ok: true, compacting: Boolean(current.compacting) };
        }
        return this.rawLocked(current, keys);
      }));
    } finally {
      if (relayState.needed) this.leadTerminal.scheduleRelay(name);
    }
  }
  enterCleanup(url, owner, { required = false } = {}) {
    const supplied = url.searchParams.get('cleanup_thread_id');
    if (supplied == null && !required) return null;
    const id = threadName(supplied ?? owner);
    if (owner && owner !== id) throw Object.assign(new Error('cleanup target belongs to another thread'), { status: 409 });
    return this.archiveConfirmed.enterAdmission(id);
  }
  async withCleanupAdmission(url, owner, run, options) {
    const done = this.enterCleanup(url, owner, options);
    try { return await run(); } finally { done?.(); }
  }

  recoveryStopConfirmed(session, binding) {
    if (session.transport === 'native' && !this.nativeOwners.confirmedVerifierExit(session)) return false;
    const saved = session.comparison_recovery_stop;
    return Boolean(saved && saved.instance === session.session_instance && saved.pane === session.comparison_instance
      && saved.pane_generation === session.pane_generation && isDeepStrictEqual(saved.binding, binding));
  }
  async stopForVerifierRecovery(name, input) {
    const { thread_id: threadId, binding } = input || {};
    if (!binding || binding.reporter !== name) die('invalid recovery stop identity');
    return this.withThreadLock(threadId, () => this.withSessionLock(name, async () => {
      const session = this.comparison.recoverySession(threadId, binding);
      if (!this.comparison.recoveryCustodyReceipt(threadId, binding)) return { state: 'pending', pending: true };
      if (this.recoveryStopConfirmed(session, binding)) return { ok: true, state: 'stopped' };
      const pending = { state: 'pending', pending: true };
      if (this.startingNames.has(name) || !session.comparison_instance || session.comparison_launch !== 'started') return pending;
      if (session.transport === 'native') {
        const owners = this.nativeOwners;
        const owner = owners.owners.get(name);
        if (!owners.matches(owner, session) || !await owners.stop(owner.launch)
            || !owners.confirmedVerifierExit(session)) return pending;
      } else {
        const live = this.liveTmux();
        if (!live) return pending;
        if (live.has(name)) {
          if (!this.comparisonPaneMatches(session)) return pending;
          this.tmux(['kill-session', '-t', `=${name}`]);
        }
        const fresh = this.liveTmux();
        if (!fresh || fresh.has(name)) return pending;
        if (this.hasMessageStart(session)) await this.withHookLock(name, () => this.messageStartController().stop(session.session_instance));
      }
      if (this.sessions[name] !== session || this.startingNames.has(name)) return pending;
      await this.finalizeConfirmedStop(session);
      session.comparison_recovery_stop = { binding: structuredClone(binding), instance: session.session_instance,
        pane: session.comparison_instance, pane_generation: session.pane_generation };
      try { await this.persistSessions(); }
      catch (error) { delete session.comparison_recovery_stop; throw error; }
      if (session.created_worktree) await this.retireVerifierCheckout(session);
      return { ok: true, state: 'stopped' };
    }));
  }

  async stopFollowUpdate(name, input, requestUrl) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid follow update recovery stop');
    const { operation_id, session_instance, pane_generation, submit_id, protocol } = input;
    if (![operation_id, session_instance, submit_id].every(value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value))
      || !Number.isInteger(pane_generation) || pane_generation < 1 || !['enrolled', 'legacy'].includes(protocol)) {
      die('invalid follow update recovery identity');
    }
    const binding = { operation_id, thread_id: threadName(input.thread_id), session_instance, pane_generation, submit_id, protocol };
    const target = this.managed(name);
    this.assertFollowUpdateStopTarget(target, binding);
    return this.withCleanupAdmission(requestUrl, target.thread_id, async () => {
      if (target.status === 'stopped' && isDeepStrictEqual(target.follow_update_recovery_stop, binding)
        && this.liveTmux()?.has(name) === false) {
        return { state: 'stopped', operation_id, session_instance };
      }
      // Refresh provider evidence before serializing the stop decision with submissions and hooks.
      if (!target.follow_update_recovery_stop) {
        if (protocol === 'enrolled') {
          await leadInput.getLeadInputReceipt(this, name, submit_id, { adapters, defaultAccount });
        } else {
          await this.getSubmissionStatus(name, submit_id, { followUpdate: true });
        }
      }
      const result = await this.stop(name, binding);
      if (result?.state === 'settled') return result;
      if (result?.pending) {
        return isDeepStrictEqual(target.follow_update_recovery_stop, binding)
          ? { ...result, operation_id, session_instance }
          : result;
      }
      return { state: 'stopped', operation_id, session_instance };
    }, { required: true });
  }
  assertFollowUpdateStopTarget(session, binding) {
    if (session.role !== 'lead' || !session.project_lead || !Number.isInteger(session.follow_update_protocol) || session.follow_update_protocol < 1
      || session.thread_id !== binding.thread_id || session.session_instance !== binding.session_instance
      || (session.pane_generation || 1) !== binding.pane_generation) {
      throw Object.assign(new Error('follow update recovery target changed'), { status: 409 });
    }
  }
  async admitFollowUpdateStop(session, binding) {
    this.assertFollowUpdateStopTarget(session, binding);
    const prior = session.follow_update_recovery_stop;
    if (prior && !isDeepStrictEqual(prior, binding)) {
      throw Object.assign(new Error('follow update recovery already owns this session'), { status: 409 });
    }

    const enrolled = binding.protocol === 'enrolled';
    const receipt = enrolled ? session.lead_input?.receipts?.[binding.submit_id] : session.follow_updates?.[binding.submit_id];
    if (!prior && receipt?.session_instance === binding.session_instance && receipt.pane_generation === binding.pane_generation) {
      const outcome = enrolled
        ? (receipt.kind === 'follow_update' ? leadInput.formatFollowUpdate(receipt).state : 'uncertain')
        : receipt.state;
      if (outcome === 'consumed' || outcome === 'no_effect') {
        return { ...binding, state: 'settled', outcome };
      }
    }
    this.typing.assertUnattended(session);
    const otherProtectedInput = Object.keys(session.protected_submits || {}).some(id => id !== binding.submit_id)
      || (session.protected_submit?.state === 'running' && session.protected_submit.id !== binding.submit_id);
    if (session.active_switch || session.prompt_open || session.lead_terminal?.active_prompt
      || otherProtectedInput || session.managed_turn?.in_flight
      || leadInput.hasUnsettledLeadInput(session, { excludeId: binding.submit_id })) {
      throw Object.assign(new Error('the project lead is holding other input'), { status: 409 });
    }
    if (!prior) {
      session.follow_update_recovery_stop = binding;
      try {
        await this.persistSessions();
      } catch (error) {
        delete session.follow_update_recovery_stop;
        throw error;
      }
    }
    return null;
  }
  async stop(name, followUpdateRecovery = null) {
    if (this.startingMeta.get(name)?.comparison_launch && this.sessions[name]?.comparison_launch !== 'started') {
      this.cancelledStarts.add(name);
      return { pending: true, state: 'starting' };
    }
    const saved = this.sessions[name];
    if (saved?.transport === 'native') {
      return this.withSessionLock(name, async () => {
        if (this.sessions[name] !== saved) throw Object.assign(Error('session changed before stop'), { status: 409 });
        if (saved.comparison_launch && !this.nativeOwners.matches(this.nativeOwners.owners.get(name), saved))
          return { pending: true, state: 'unknown' };
        const stopped = await this.nativeOwners.stop({ version: saved.native_runtime.version, name,
          instance: saved.session_instance, generation: saved.pane_generation });
        if (!stopped) return { pending: true, state: 'unknown' };
        if (saved.comparison_launch === 'starting') saved.comparison_launch = 'cancelled';
        if (saved.status !== 'stopped') await this.finalizeConfirmedStop(saved);
        if (planning.isPlanning(saved) && !await this.removePlanningCheckout(name)) return { pending: true, state: 'cleanup' };
      });
    }
    if (saved?.comparison_launch === 'cancelled') return;
    if (saved && ['prepared', 'starting'].includes(saved.comparison_launch)) {
      const state = this.comparisonLaunchState(saved);
      if (state === 'starting') return { pending: true, state: 'unknown' };
      if (state === 'absent') {
        // Fence this exact saved retry before asynchronously cleaning up its worktree.
        saved.comparison_launch = 'cancelled';
        return this.finalizeConfirmedStop(saved);
      }
      this.confirmComparisonLaunch(saved);
    }
    this.managed(name);
    return this.withSessionLock(name, async () => {
      const pre = this.managed(name);
      if (pre !== saved) throw Object.assign(new Error('session changed before stop'), { status: 409 });
      if (followUpdateRecovery) {
        const settled = await this.withHookLock(name, () => this.admitFollowUpdateStop(pre, followUpdateRecovery));
        if (settled) return settled;
      }
      const verifyHelper = pre.role !== 'lead';
      if (verifyHelper) {
        const pending = this.confirmLegacyHelperStop(pre);
        if (pending) return pending;
      }
      if (this.hasMessageStart(pre)) await this.withHookLock(name, () => this.messageStartController().stop(pre.session_instance));
      const adapter = adapters[pre.cli];
      const enrolled = isSessionEnrolled(pre);
      if (!verifyHelper && (enrolled || followUpdateRecovery)) {
        this.tmux(['kill-session', '-t', `=${name}`]);
        const live = this.liveTmux();
        if (!live || live.has(name)) {
          return {
            pending: true,
            state: !live ? 'unknown' : 'running',
            ...(pre.end_reason ? { end_reason: pre.end_reason } : {}),
          };
        }
      } else if (!verifyHelper && !pre.end_reason) {
        // Exact targeting avoids matching a longer name once this session exits.
        this.tmux(['kill-session', '-t', `=${name}`]);
      }
      if (enrolled && typeof adapter?.reconcileSessionOnStop !== 'function' && typeof adapter?.turnPoller === 'function') {
        await adapter.turnPoller.call(this, pre.cli, { sessionName: name }).catch(error => this.log(error));
      }
      return this.withHookLock(name, async () => {
        const session = this.managed(name);
        if (isSessionEnrolled(session)) {
          await this.prepareOfflineHooksForSession(name);
          if (typeof adapter?.reconcileSessionOnStop === 'function') {
            await adapter.reconcileSessionOnStop.call(this, session, { lockHeld: true });
          }
          await leadInput.revisitPendingCandidates(this, session);
          await leadInput.finalizeOnStop(this, session, { adapter, stopConfirmed: true });
        }
        await this.retainLegacySubmitsOnStop(session);
        this.clearSubmitState(name);
        this.abortToolRuns(name);
        if (session.end_reason) return this.stopFatal(session, { exitConfirmed: verifyHelper });
        await this.removeMcpConfig(name);
        this.copyHashes?.delete(name);
        session.prompt_open = false;
        session.status = 'stopped'; session.stopped_at = new Date().toISOString();
        if (session.compacting) await this.finishCompaction(session, false, 'session ended during compaction', { wait: false });
        this.screens.killSession(name);
        this.win?.onStop(session);
        await this.persistSessions();
        if (planning.isPlanning(session)) await this.removePlanningCheckout(name);
        else if (session.role === 'verifier' && session.created_worktree) await this.retireVerifierCheckout(session);
        await fsp.rm(path.join(this.stateDir, 'settings', `${name}.mcp.json`), { force: true });
        this.sweepAgyTools();
      });
    });
  }
  async finalizeConfirmedStop(session, { retired = false, lockHeld = false } = {}) {
    const name = session.name;
    const adapter = adapters[session.cli];
    if (isSessionEnrolled(session)) {
      if (!lockHeld) {
        await this.prepareOfflineHooksForSession(name);
        if (typeof adapter?.reconcileSessionOnStop === 'function') {
          await adapter.reconcileSessionOnStop.call(this, session, { lockHeld: true });
        }
        await leadInput.revisitPendingCandidates(this, session);
      }
      await leadInput.finalizeOnStop(this, session, { adapter });
    }
    await this.retainLegacySubmitsOnStop(session);
    this.clearSubmitState(name);
    this.abortToolRuns(name);
    await this.removeMcpConfig(name);
    this.copyHashes?.delete(name);
    session.prompt_open = false;
    session.status = 'stopped';
    session.stopped_at = new Date().toISOString();
    if (retired) session.retired = true;
    if (session.compacting) await this.finishCompaction(session, false, 'session ended during compaction', { wait: false });
    this.screens.killSession(name);
    this.win?.onStop(session);
    await this.persistSessions();
    this.sweepAgyTools();
  }
  async restartSession(name, input, { requestUrl } = {}) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid restart body');
    const { action } = input;
    if (!['stop', 'inspect', 'retire'].includes(action)) die('action must be stop, inspect or retire');
    const threadId = threadName(input.thread_id);
    const hasAttempt = Object.hasOwn(input, 'restart_attempt') && input.restart_attempt !== undefined && input.restart_attempt !== null;
    if (action === 'stop') {
      if (hasAttempt) die('restart_attempt is not allowed for stop');
    } else if (!hasAttempt || typeof input.restart_attempt !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(input.restart_attempt)) {
      die('restart_attempt required');
    }
    const restartAttempt = hasAttempt ? input.restart_attempt : null;
    const validateTarget = (allowRetiredLive = true) => {
      const currentSession = this.sessions[name] || null;
      const currentStarting = this.startingMeta.get(name) || null;
      if (currentStarting) {
        if (currentStarting.role !== 'lead' || currentStarting.thread_id !== threadId) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
        if (restartAttempt && currentStarting.restart_attempt !== restartAttempt) throw Object.assign(new Error('restart_attempt mismatch'), { status: 409 });
      }
      if (currentSession) {
        if (currentSession.role !== 'lead' || currentSession.thread_id !== threadId) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
        if (restartAttempt && currentSession.restart_attempt !== restartAttempt) throw Object.assign(new Error('restart_attempt mismatch'), { status: 409 });
      }
      let hadLive = false;
      if (!currentSession && !currentStarting && !this.nativeOwners?.reserved(name)) {
        const live = this.liveTmux();
        hadLive = Boolean(live && live.has(name));
        if (hadLive && !(allowRetiredLive && restartAttempt && this.isRetiredStart(name, threadId, restartAttempt))) {
          throw Object.assign(new Error('session is not a managed lead'), { status: 409 });
        }
      }
      return { session: currentSession, starting: currentStarting, hadLive };
    };
    const { session } = validateTarget(true);
    if (session?.transport === 'native' || this.nativeOwners?.reserved(name)) {
      const done = requestUrl && action !== 'inspect' ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
      try {
        return await this.withSessionLock(name, () => {
          validateTarget(true);
          return require('./lib/native/lifecycle').restart(this, name, action, threadId, restartAttempt, publicSession);
        });
      } finally { done?.(); }
    }
    if (action === 'inspect') {
      const retired = this.isDurablyRetired(name, threadId, restartAttempt);
      const retiring = this.isRetiredStart(name, threadId, restartAttempt);
      if (this.startingNames.has(name) && !session) return { state: 'starting' };
      const live = this.liveTmux();
      if (session) {
        if (!live) return { state: 'unknown' };
        if (live.has(name)) {
          if (session.status === 'stopped' || retiring) return { state: 'running' };
          return { state: 'running', session: publicSession(session) };
        }
        if (retired) return { state: 'retired' };
        if (retiring) return { state: 'unknown' };
        return { state: 'stopped', session: publicSession(session) };
      }
      if (!live) return { state: 'unknown' };
      if (live.has(name)) return { state: 'running' };
      if (retired) return { state: 'retired' };
      if (retiring) return { state: 'unknown' };
      return { state: 'absent' };
    }
    const done = requestUrl ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
    try {
      return await this.finishRestartCleanup(name, threadId, action, restartAttempt, validateTarget);
    } finally { done?.(); }
  }
  async finishRestartCleanup(name, threadId, action, restartAttempt, validateTarget) {
    const lock = `restart:${name}`;
    const { hadLive: initialHadLive } = validateTarget(true);
    if (action === 'stop') return this.withThreadLock(lock, async () => {
      validateTarget(false);
      if (this.startingNames.has(name)) {
        this.cancelledStarts.add(name);
        this.tmux(['kill-session', '-t', `=${name}`]);
        const live = this.liveTmux();
        if (!live) return { state: 'unknown' };
        if (live.has(name)) return { state: 'running' };
        if (this.startingNames.has(name)) return { state: 'starting' };
      }
      const current = this.sessions[name] || null;
      if (!current) {
        const live = this.liveTmux();
        if (!live) return { state: 'unknown' };
        return { state: 'absent' };
      }
      if (current.status === 'stopped') {
        const live = this.liveTmux();
        if (!live) return { state: 'unknown' };
        if (live.has(name)) {
          this.tmux(['kill-session', '-t', `=${name}`]);
          const after = this.liveTmux();
          if (!after) return { state: 'unknown' };
          if (after.has(name)) return { state: 'running', session: publicSession(current) };
        }
        return { state: 'stopped', session: publicSession(current) };
      }
      if (this.hasMessageStart(current)) await this.withSessionLock(name, () => this.withHookLock(name, () => this.messageStartController().stop(current.session_instance)));
      this.tmux(['kill-session', '-t', `=${name}`]);
      const live = this.liveTmux();
      if (!live) return { state: 'unknown' };
      if (live.has(name)) return { state: 'running', session: publicSession(current) };
      await this.finalizeConfirmedStop(current);
      return { state: 'stopped', session: publicSession(current) };
    });
    const key = this.retireKey(name, threadId, restartAttempt);
    const wasRetired = this.isRetiredStart(name, threadId, restartAttempt);
    if (!this.retiredRestarts.has(key)) {
      this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: restartAttempt, retired_at: new Date().toISOString() });
    }
    await this.ensureRetiredPersisted(key);
    return this.withThreadLock(lock, async () => {
      const { session: currentSession, starting: currentStarting } = validateTarget(wasRetired && initialHadLive);
      if (currentStarting && this.startingNames.has(name)) this.cancelledStarts.add(name);
      if (currentSession || (currentStarting && this.startingNames.has(name))) this.tmux(['kill-session', '-t', `=${name}`]);
      const live = this.liveTmux();
      if (!live) return { state: 'unknown' };
      if (live.has(name)) return { state: 'running' };
      if (this.startingNames.has(name)) return { state: 'starting' };
      if (currentSession && currentSession.status !== 'stopped') await this.finalizeConfirmedStop(currentSession, { retired: true });
      return { state: 'retired' };
    });
  }
  gitPath(worktree, name) {
    const result = command('git', ['-C', worktree, 'rev-parse', '--git-path', name]);
    return result.ok ? result.stdout.trim() : null;
  }
  mergeInProgress(worktree) {
    const marker = this.gitPath(worktree, 'MERGE_HEAD');
    return Boolean(marker && fs.existsSync(marker));
  }
  rebaseInProgress(worktree) {
    return ['rebase-merge', 'rebase-apply'].some(name => {
      const marker = this.gitPath(worktree, name);
      return marker && fs.existsSync(marker);
    });
  }
  // Answers `{ok, commit}`, with no `commit` when the files kept out of git were the only change.
  archiveCommit(worktree, message, session) {
    const key = Object.entries(session?.repos || {}).find(([, member]) => path.resolve(member.worktree) === worktree)?.[0] || 'primary';
    const kept = require('./lib/base-switch').keepFromArchive(this, session?.thread_id, { key, cwd: worktree }, { command });
    if (!kept.ok) return { ok: false, reason: kept.reason, code: 'copy_failed' };
    this.archiveFault?.('copied');
    const added = command('git', ['-C', worktree, 'add', '-A']);
    if (!added.ok) return { ok: false, reason: added.stderr.trim() || 'git add failed' };
    if (kept.names.length) {
      const removed = command('git', ['-C', worktree, '--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--ignore-unmatch', '--', ...kept.names]);
      if (!removed.ok) return { ok: false, reason: removed.stderr.trim() || 'git rm failed' };
    }
    let commit;
    if (!kept.copied || this.mergeInProgress(worktree) || !command('git', ['-C', worktree, 'diff', '--cached', '--quiet']).ok) {
      const committed = command('git', ['-C', worktree, ...gitIdentityArgs(worktree), 'commit', '-m', message]);
      if (!committed.ok) return { ok: false, reason: committed.stderr.trim() || 'git commit failed' };
      const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
      if (!head.ok) return { ok: false, reason: head.stderr.trim() || 'git rev-parse failed' };
      commit = head.stdout.trim();
    }
    this.archiveFault?.('committed');
    kept.remove();
    this.archiveFault?.('removed');
    return { ok: true, commit };
  }
  // Shared by legacy Archive and the confirmed Archive's preserve step. The hooks let the
  // confirmed path record its per-item custody manifest before and after each mutation, defer
  // a checkout it must protect, and settle one an interrupted attempt already finished.
  async teardownWorktrees(sessions, { candidates, before, after, protect, inspectFirst } = {}) {
    const found = candidates || sessions.filter(session => !planning.isPlanning(session)).flatMap(session => session.repos
      ? Object.values(session.repos).map(member => ({ session, worktree: member.worktree, detached: session.role === 'verifier' }))
      : session.created_worktree && session.role !== 'verifier' ? [{ session, worktree: session.worktree, detached: false }] : []);
    const worktrees = [...new Map(found.map(item => [path.resolve(item.worktree), item])).values()];
    const committed = []; const removed = []; const kept = [];
    const keep = async (worktree, reason, code) => { kept.push({ worktree, reason, ...(code && after ? { code } : {}) }); await after?.(worktree, { state: 'kept', reason }); return reason; };
    for (const item of worktrees) {
      const { session, detached } = item;
      const worktree = path.resolve(item.worktree);
      // A worker checkout the sub-lead already merged and removed has nothing left to keep.
      // Only a confirmed ENOENT counts: an unreadable path (EACCES) may still hold work.
      const prior = await inspectFirst?.(worktree);
      if (prior?.removed) { if (prior.commit) committed.push({ worktree, commit: prior.commit }); removed.push(worktree); await after?.(worktree, { state: 'removed' }); continue; }
      try { fs.statSync(worktree); } catch (error) { if (error.code === 'ENOENT') { await after?.(worktree, { state: 'removed', absent: true }); continue; } }
      const guard = await protect?.(worktree);
      if (guard) { await keep(worktree, guard.reason, guard.code); continue; }
      const retirement = await this.win.retire(session, { kind: detached ? 'verifier' : 'other', destroy: async () => {
        const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
        const prior_detail = await before?.(worktree, { head_before: head.ok ? head.stdout.trim() : null });
        if (detached && this.rebaseInProgress(worktree)) {
          return { gone: false, reason: await keep(worktree, 'rebase in progress', 'rebase_in_progress'), alreadyKept: true };
        } else if (detached) {
          const status = command('git', ['-C', worktree, 'status', '--porcelain']);
          if (!status.ok || status.stdout.trim()) { return { gone: false, reason: await keep(worktree, status.stderr.trim() || 'worktree has uncommitted changes', 'worktree_dirty'), alreadyKept: true }; }
        } else if (this.mergeInProgress(worktree)) {
          const result = this.archiveCommit(worktree, 'WIP: archived (mid-merge)', session);
          if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, result.code || 'commit_failed'), alreadyKept: true }; }
          committed.push({ worktree, commit: result.commit });
        } else if (this.rebaseInProgress(worktree)) {
          return { gone: false, reason: await keep(worktree, 'rebase in progress', 'rebase_in_progress'), alreadyKept: true };
        } else {
          const status = command('git', ['-C', worktree, 'status', '--porcelain']);
          if (!status.ok) { return { gone: false, reason: await keep(worktree, status.stderr.trim() || 'git status failed', 'status_failed'), alreadyKept: true }; }
          if (status.stdout.trim()) {
            const result = this.archiveCommit(worktree, 'WIP: archived', session);
            if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, result.code || 'commit_failed'), alreadyKept: true }; }
            if (result.commit) {
              committed.push({ worktree, commit: result.commit });
              await after?.(worktree, { commit: result.commit });
            }
          }
        }
        const clean = command('git', ['-C', worktree, 'status', '--porcelain']);
        if (!clean.ok) { return { gone: false, reason: await keep(worktree, clean.stderr.trim() || 'git status failed', 'status_failed'), alreadyKept: true }; }
        if (clean.stdout.trim()) { return { gone: false, reason: await keep(worktree, 'worktree has uncommitted changes', 'worktree_dirty'), alreadyKept: true }; }
        // An interrupted earlier pass may have committed before it was stopped: the head moved
        // since the manifest recorded it, so keep that commit in the cumulative evidence.
        if (prior_detail?.head_before && !committed.some(entry => entry.worktree === worktree)) {
          const now = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
          if (now.ok && now.stdout.trim() !== prior_detail.head_before) { committed.push({ worktree, commit: now.stdout.trim() }); await after?.(worktree, { commit: now.stdout.trim() }); }
        }
        const result = command('git', ['-C', worktree, 'worktree', 'remove', worktree]);
        if (!result.ok) { return { gone: false, reason: await keep(worktree, result.stderr.trim() || 'git worktree remove failed', 'remove_failed'), alreadyKept: true }; }
        removed.push(worktree);
        await after?.(worktree, { state: 'removed' });
        if (session.repos) await fsp.rmdir(session.worktree).catch(() => {});
        return { gone: true };
      } });
      if (retirement.kept && !kept.some(entry => entry.worktree === worktree)) await keep(worktree, retirement.reason, retirement.engine === 'godot' ? 'godot_open' : 'unity_open');

    }
    return { committed, removed, kept };
  }
  async archive(threadId, keep = [], asideTurnIds = [], cancelAttempts = []) {
    const names = [...new Set((Array.isArray(keep) ? keep : []).filter(storedName))];
    const turnIds = [...new Set((Array.isArray(asideTurnIds) ? asideTurnIds : []).filter(id => typeof id === 'string' && id))];
    if (typeof threadId !== 'string' || !threadId) throw Object.assign(new Error('thread_id required'), { status: 400 });
    threadName(threadId);
    // Register before any await: a confirmed Archive fence drains handlers registered here
    // and refuses a handler that arrives after it.
    const leaveLegacy = this.archiveConfirmed?.enterLegacy(threadId) || (() => {});
    let owned = null;
    try {
      // Ownership reaches disk before the first mutation, so a restart can tell that a cleanup
      // (and any Git child it left behind) was admitted even when it wrote no marker.
      owned = this.writers.admit('archive', threadId, this.archiveScope(threadId));
      await owned.ready;
      return await this.archiveLegacy(threadId, names, turnIds, cancelAttempts);
    } finally { await owned?.leave(); leaveLegacy(); }
  }
  // The checkouts and uploads a cleanup of this thread can touch, with each head as admitted.
  archiveScope(threadId) {
    const paths = []; const heads = {};
    for (const session of Object.values(this.sessions)) {
      if (session.thread_id !== threadId || session.name.startsWith('wc-login-')) continue;
      for (const worktree of session.repos ? Object.values(session.repos).map(member => member.worktree) : [session.worktree]) {
        if (typeof worktree !== 'string' || !path.isAbsolute(worktree)) continue;
        paths.push(worktree);
        const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
        if (head.ok) heads[path.resolve(worktree)] = head.stdout.trim();
      }
    }
    paths.push(path.join(this.stateDir, 'uploads', threadId));
    return { paths, heads };
  }
  async archiveLegacy(threadId, names, turnIds, cancelAttempts) {
    const threadLeadSessions = Object.values(this.sessions).filter(s => !s.name.startsWith('wc-login-') && s.thread_id === threadId && s.role === 'lead');
    for (const s of threadLeadSessions) {
      await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
        const cur = this.sessions[s.name];
        if (!cur) return;
        if (leadInput.hasUnsettledLeadInput(cur) || cur.managed_turn?.in_flight || Object.keys(cur.protected_submits || {}).length > 0) {
          throw Object.assign(new Error('lead input or turn completion is unsettled'), { status: 409 });
        }
      }));
    }
    if (!Array.isArray(cancelAttempts)) die('invalid cancel_attempts');
    const pendingAttempts = [];
    for (const item of cancelAttempts) {
      if (!item || typeof item.name !== 'string' || typeof item.restart_attempt !== 'string') die('invalid cancel_attempts');
      const result = await this.restartSession(item.name, { action: 'retire', thread_id: threadId, restart_attempt: item.restart_attempt });
      if (result.state !== 'retired') pendingAttempts.push(item.name);
    }
    if (pendingAttempts.length) return { pending: true, pending_sessions: pendingAttempts };
    await this.commands.beginArchive(threadId);
    for (const request of this.uploadRequests.get(threadId) || []) request.destroy();
    try { return await this.withThreadLock(threadId, async () => {
    if (this.comparison.pendingRecovery(threadId)) throw Object.assign(new Error('verifier recovery custody pending'), { status: 409 });
    this.archivingThreads.add(threadId);
    try {
    await this.persistArchiveMarkers();
    this.screens.killThread(threadId);
    // Drafting checkouts are disposable and may still be starting, with no session record yet.
    const drafts = new Map((await planning.listRecords(this.stateDir)).filter(record => record.thread_id === threadId).map(record => [record.name, record.attempt_id]));
    for (const meta of [...(this.startingMeta?.values() || []), ...Object.values(this.sessions)]) if (planning.isPlanning(meta) && meta.thread_id === threadId) drafts.set(meta.name, meta.attempt_id);
    const unsettled = [];
    for (const [draft, attempt] of drafts) if ((await this.cancelPlanning(draft, threadId, attempt)).pending) unsettled.push(draft);
    if (unsettled.length) return { pending: true, pending_sessions: unsettled };
    const aside_turns_stopped = [];
    for (const turnId of turnIds) {
      try { await this.asideTurns.stop(turnId); aside_turns_stopped.push(turnId); }
      catch (error) { if (error.status !== 400) throw error; }
    }
    const sessions = Object.values(this.sessions).filter(session => !session.name.startsWith('wc-login-') && session.thread_id === threadId);
    const stopped = []; const pending = [];
    // Include owners whose launch never made it into the session registry.
    // An interrupt or process signal alone cannot authorize checkout removal.
    if (this.nativeOwners && !await this.nativeOwners.stopThread(threadId)) {
      return { pending: true, pending_sessions: sessions.filter(s => s.transport === 'native').map(s => s.name),
        stopped, committed: [], removed: [], kept: [], aside_turns_stopped };
    }
    // Confirm fatal stops before touching any other session or worktree. A retry can
    // then archive the entire thread without a partially processed checkout.
    for (const session of sessions.filter(session => session.end_reason && !session.archived_pending)) {
      const result = await this.stop(session.name);
      if (result?.pending) pending.push(session);
      else stopped.push(session.name);
    }
    if (pending.length) {
      const bridge = this.win.archiveCheck(threadId);
      return { pending: true, pending_sessions: [...new Set([...pending.map(session => session.name), ...bridge.pending])], stopped, committed: [], removed: [], kept: pending.map(session => ({ worktree: session.worktree, reason: session.end_reason })), ...(aside_turns_stopped.length ? { aside_turns_stopped } : {}) };
    }
    for (const session of sessions) {
      if (session.archived_pending || session.end_reason) continue;
      const result = await this.stop(session.name);
      if ((session.role !== 'lead' || session.comparison_launch || session.transport === 'native') && result?.pending) pending.push(session);
      else stopped.push(session.name);
    }
    const bridge = this.win.archiveCheck(threadId);
    if (bridge.pending.length || pending.length) return { pending: true, pending_sessions: [...new Set([...bridge.pending, ...pending.map(session => session.name)])], stopped, committed: [], removed: [], kept: [], ...(aside_turns_stopped.length ? { aside_turns_stopped } : {}) };
    const { committed, removed, kept } = await this.teardownWorktrees(sessions);
    await this.win.archiveFinish(threadId, kept).catch(error => this.log(error));
    for (const item of this.win.archiveFailed(threadId)) {
      if (item.retire && !kept.some(entry => path.resolve(entry.worktree) === path.resolve(item.worktree))) kept.push({ worktree: item.worktree, reason: item.reason });
    }
    const keptWorktrees = new Set(kept.map(item => path.resolve(item.worktree)));
    for (const session of sessions) {
      const worktree = typeof session.worktree === 'string' ? path.resolve(session.worktree) : null;
      this.abortToolRuns(session.name);
      if ((worktree && keptWorktrees.has(worktree)) || (session.repos && Object.values(session.repos).some(member => keptWorktrees.has(path.resolve(member.worktree))))) {
        if (session.repos) session.repos = Object.fromEntries(Object.entries(session.repos).filter(([, member]) => keptWorktrees.has(path.resolve(member.worktree))));
        // A rebase cannot be safely archived. Keep enough ownership information for a later
        // archive after it is resolved, while making clear that this session is no longer live.
        session.archived_pending = true;
        session.status = 'stopped';
        session.running = false;
      } else {
        delete this.sessions[session.name];
      }
    }
    await this.persistSessions();
    let uploads_removed = null; let uploads_error;
    if (!kept.some(item => item.reason === 'rebase in progress')) {
      // Only a finished archive counts: the hub reopens a thread whose archive kept a rebase or
      // could not remove its uploads, and that thread takes uploads again. Still inside the lock,
      // so an upload queued behind it sees this.
      try {
        const uploads = path.join(this.stateDir, 'uploads', threadId); const keptDir = path.join(this.stateDir, 'kept', threadId);
        for (const name of names) {
          const source = path.join(uploads, name); let stat;
          try { stat = await fsp.lstat(source); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
          if (!stat.isFile()) continue;
          await mkdir(keptDir);
          try { await fsp.rename(source, path.join(keptDir, name)); }
          catch (error) { if (error.code !== 'EXDEV') throw error; await fsp.copyFile(source, path.join(keptDir, name)); await fsp.unlink(source); }
        }
        await fsp.rm(uploads, { recursive: true, force: true }); uploads_removed = true; this.archivedThreads.add(threadId); await this.screens.removeThreadDir(threadId); }
      catch (error) { uploads_removed = false; uploads_error = error.message; }
    }
    const kept_uploads = [];
    for (const name of names) { try { if ((await fsp.lstat(path.join(this.stateDir, 'kept', threadId, name))).isFile()) kept_uploads.push(name); } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; } }
    const copies = require('./lib/base-switch').archiveCopies(this, threadId);
    return { stopped, committed, removed, kept, kept_uploads, uploads_removed, ...(copies.length ? { copies } : {}), ...(aside_turns_stopped.length ? { aside_turns_stopped } : {}), ...(uploads_error ? { uploads_error } : {}) };
    } finally {
      // A confirmed fence installed meanwhile owns this marker.
      if (!this.archiveFenced(threadId)) this.archivingThreads.delete(threadId);
      await this.persistArchiveMarkers();
    }
    }); } finally {
      const remaining = this.closingThreads.get(threadId) - 1;
      if (remaining) this.closingThreads.set(threadId, remaining); else this.closingThreads.delete(threadId);
    }
  }
  // One copy at a time per session: two overlapping copies read the same offset and the
  // same copied file, so both would append the same new lines.
  copyTranscript(session, source, followup, options = {}) {
    this.copying ??= new Map();
    const before = this.copying.get(session.name) || Promise.resolve();
    const run = before.catch(() => {}).then(async () => { let result; try { result = await this.copyTranscriptNow(session, source, options); } catch (error) { if (!followup || error.code !== 'ENOENT') throw error; } return followup ? followup() : result; });
    const settled = run.catch(() => {});
    this.copying.set(session.name, settled);
    settled.then(() => { if (this.copying.get(session.name) === settled) this.copying.delete(session.name); });
    return run;
  }
  sweepCopyHashes() {
    if (!this.copyHashes) return;
    for (const [name, entry] of this.copyHashes) if (Date.now() - entry.used > COPY_HASHES_IDLE_MS) this.copyHashes.delete(name);
  }
  async copyTranscriptNow(session, source, { final = false } = {}) {
    this.copyHashes ??= new Map();
    this.sweepCopyHashes();
    if (!source || (adapters[session.cli]?.turnPoller && session.end_reason && !final)) return { offset: 0, lines: [] };
    let stat = adapters[session.cli]?.turnPoller ? null : await fsp.stat(source);
    const current = session.transcript_source;
    let begin = adapters[session.cli]?.turnPoller ? (current?.offset || 0) : (current && (current.path !== source || stat.size < current.offset || stat.ino !== current.ino) ? 0 : (current?.offset || 0));
    if (!adapters[session.cli]?.turnPoller && current?.path === source && current.ino === stat.ino && stat.size === current.offset && session.transcript_path && !session.transcript_unsaved) return { offset: current.offset, lines: [] };
    const file = await fsp.open(source, 'r'); let text;
    try { if (adapters[session.cli]?.turnPoller) { stat = await file.stat(); if (!adapters[session.cli].validTranscript(final ? { ...session, end_reason: null } : session, stat, begin)) return { offset: begin, lines: [] }; if (stat.size === begin && current?.path === source && current.ino === stat.ino && session.transcript_path && !session.transcript_unsaved) return { offset: begin, lines: [] }; } const size = stat.size - begin; const buffer = Buffer.alloc(Math.max(size, 0)); await file.read(buffer, 0, buffer.length, begin); text = buffer.toString('utf8'); } finally { await file.close(); }
    // A JSONL record isn't durable until its newline arrives.  Leave an unfinished
    // tail for the next read instead of copying a fragment and advancing past it.
    const newline = text.lastIndexOf('\n');
    const complete = newline < 0 ? '' : text.slice(0, newline + 1);
    const lines = complete ? complete.slice(0, -1).split('\n').map(line => adapters[session.cli]?.redact?.(line) ?? line) : [];
    const nextOffset = begin + Buffer.byteLength(complete);
    const target = path.join(this.stateDir, 'transcripts', session.thread_id, `${session.name}.jsonl`);
    let additions = [];
    if (lines.length) {
      // Each session keeps its kept copy's line hashes in memory, valid while the kept
      // file's inode and size match what this copier last left there.  Anything else
      // (first copy, restart, a crash fragment, an outside edit) rebuilds from the file.
      const now = Date.now();
      let kept = this.copyHashes.get(session.name);
      let keptStat = null;
      try { keptStat = await fsp.stat(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (!kept || kept.target !== target || !keptStat || keptStat.ino !== kept.ino || keptStat.size !== kept.size) {
        this.copyHashes.delete(session.name);
        let copied = '';
        try { copied = await fsp.readFile(target, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (copied && !copied.endsWith('\n')) { copied = copied.slice(0, copied.lastIndexOf('\n') + 1); await fsp.truncate(target, Buffer.byteLength(copied)); this.transcriptProofs?.delete(target); keptStat = await fsp.stat(target); }
        kept = { target, ino: keptStat?.ino, size: Buffer.byteLength(copied), hashes: new Set(copied.split('\n').filter(Boolean).map(line => crypto.createHash('sha256').update(line).digest('hex'))) };
      }
      kept.used = now;
      const fresh = new Map();
      for (const line of lines) { const hash = crypto.createHash('sha256').update(line).digest('hex'); if (!kept.hashes.has(hash) && !fresh.has(hash)) fresh.set(hash, line); }
      additions = [...fresh.values()];
      if (additions.length) {
        // Only our serialized append may advance an existing proof. Any other disk
        // revision (including a repaired fragment) forces a new generation.
        const proof = keptStat && this.transcriptProof(target, keptStat);
        await mkdir(path.dirname(target));
        // Hashes join the set only once the append succeeded; a failed append may have
        // left part of a write behind, so the next copy rebuilds from the file.
        const addition = `${additions.join('\n')}\n`;
        try { await fsp.appendFile(target, addition, { mode: 0o600 }); }
        catch (error) { this.copyHashes.delete(session.name); this.transcriptProofs?.delete(target); throw error; }
        for (const hash of fresh.keys()) kept.hashes.add(hash);
        const after = await fsp.stat(target); kept.ino = after.ino; kept.size = after.size;
        if (proof && after.dev === keptStat.dev && after.ino === keptStat.ino && after.size === keptStat.size + Buffer.byteLength(addition)) {
          proof.revision = this.transcriptRevision(after);
          proof.completeEnd = null;
        } else this.transcriptProofs?.delete(target);
      }
      if (kept.ino !== undefined) this.copyHashes.set(session.name, kept);
    }
    const changed = session.transcript_path !== target || !current || current.path !== source || current.offset !== nextOffset || current.ino !== stat.ino;
    session.transcript_path = target;
    session.transcript_source = { path: source, offset: nextOffset, ino: stat.ino };
    if (changed || session.transcript_unsaved) {
      try { await this.persistSessions(); delete session.transcript_unsaved; }
      catch (error) { session.transcript_unsaved = true; throw error; }
    }
    return { offset: nextOffset, lines: additions };
  }
  transcriptRevision(stat) {
    return `${stat.dev}:${stat.ino}:${stat.birthtimeMs}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  }
  transcriptProof(file, stat) {
    this.transcriptProofs ??= new Map();
    const revision = this.transcriptRevision(stat);
    let proof = this.transcriptProofs.get(file);
    if (!proof || proof.revision !== revision) {
      proof = { gen: crypto.randomUUID(), revision, ends: new Set(), completeEnd: null };
    }
    this.transcriptProofs.delete(file);
    this.transcriptProofs.set(file, proof);
    if (this.transcriptProofs.size > MAX_TRANSCRIPT_PROOFS) this.transcriptProofs.delete(this.transcriptProofs.keys().next().value);
    return proof;
  }
  async readTranscript(file, offset, known, tail = false) {
    if (!file) return { offset: 0, data: '', ...(tail ? { start: 0 } : {}) };
    let handle;
    try { handle = await fsp.open(file, 'r'); } catch (error) { if (error.code === 'ENOENT') { this.transcriptProofs?.delete(file); return null; } throw error; }
    try {
      const stat = await handle.stat(); const proof = this.transcriptProof(file, stat); const { gen } = proof; const end = stat.size;
      const split = typeof known === 'string' ? known.lastIndexOf(':') : -1;
      const valid = split > 0 && /^(0|[1-9]\d*)$/.test(known.slice(split + 1));
      const currentEnd = tail ? proof.completeEnd : end;
      if (valid && known === `${gen}:${currentEnd}`) return { unchanged: true, gen, end: currentEnd };
      const requested = Number(offset);
      const start = tail && proof.ends.has(requested) && requested <= end && valid && known === `${gen}:${requested}` ? requested : 0;
      // Legacy clients retain their slicing semantics. Tail clients get a full
      // replacement whenever their splice cannot be proven.
      const readStart = tail ? start : 0;
      const buffer = Buffer.alloc(end - readStart); let read = 0;
      while (read < buffer.length) { const result = await handle.read(buffer, read, buffer.length - read, readStart + read); if (!result.bytesRead) throw new Error('transcript truncated during read'); read += result.bytesRead; }
      const after = await handle.stat();
      if (this.transcriptRevision(after) !== this.transcriptRevision(stat)) { this.transcriptProofs.delete(file); throw new Error('transcript changed during read'); }
      // A forgotten session has no copier to repair an interrupted final record.
      const complete = buffer.length && buffer[buffer.length - 1] !== 10
        ? buffer.subarray(0, buffer.lastIndexOf(10) + 1)
        : buffer;
      const completeEnd = start + complete.length;
      proof.completeEnd = completeEnd;
      // A complete legacy read may bootstrap a viewer that opts into tails on
      // the next request. A legacy end pointing inside a fragment cannot.
      if (tail || completeEnd === end) {
        if (proof.ends.size >= MAX_TRANSCRIPT_ENDS && !proof.ends.has(completeEnd)) proof.ends.delete(proof.ends.values().next().value);
        proof.ends.add(completeEnd);
      }
      if (!tail) return { offset: end, data: buffer.subarray(Number(offset)).toString('utf8'), gen, end };
      return { offset: completeEnd, data: complete.toString('utf8'), gen, end: completeEnd, start };
    } finally { await handle.close(); }
  }
  async transcript(name, offset = 0, known, tail = false) {
    let session;
    try { session = this.managed(name); } catch (error) {
      // Forgotten archived sessions have no copier, but retain their transcript.
      const thread = /^wc-([A-Za-z0-9]+)-[a-z]/.exec(safeName(name, 'session name'))?.[1];
      const kept = thread && await this.readTranscript(path.join(this.stateDir, 'transcripts', thread, `${name}.jsonl`), offset, known, tail);
      if (!kept) throw error;
      return kept;
    }
    if (!session.source_transcript && !session.end_reason) { if (adapters[session.cli]?.bindTranscript) await this.bindTranscript(session); else session.source_transcript = await adapters[session.cli]?.findTranscript(session, session.account_dir); }
    return this.copyTranscript(session, session.source_transcript, async () => await this.readTranscript(session.transcript_path, offset, known, tail) || { offset: 0, data: '', ...(tail ? { start: 0 } : {}) });
  }
  async spool(kind, payload, { durable = false } = {}) {
    const dir = path.join(this.stateDir, 'spool', kind);
    const deliveryId = payload.delivery_id || crypto.randomUUID();
    let timestamp = Date.now(), order = '';
    if (kind === 'cards') timestamp = this.orderTime();
    if (kind === 'events') {
      // The ID is random. Use a separate sort key for locally prepared events in the same millisecond.
      timestamp = Math.max(timestamp, this.eventSpoolTime ?? 0);
      this.eventSpoolOrder = timestamp === this.eventSpoolTime ? this.eventSpoolOrder + 1 : 0;
      this.eventSpoolTime = timestamp;
      order = `${String(this.eventSpoolOrder).padStart(8, '0')}-`;
    }
    const name = `${String(timestamp).padStart(15, '0')}-${order}${deliveryId}.json`;
    const file = path.join(dir, name);
    const stored = { ...payload, delivery_id: deliveryId };
    await (durable ? writeReportFile : atomicWrite)(file, `${json(stored)}\n`);
    return { file, payload: stored };
  }
  // One strictly increasing clock stamps ordinary card files and journaled worker results, so a
  // same-thread card and result compare by their stored times.
  orderTime() {
    this.cardSpoolTime = Math.max(Date.now(), (this.cardSpoolTime ?? 0) + 1);
    return this.cardSpoolTime;
  }
  deliveryId(file) {
    const match = /-([0-9a-f-]{36})\.json$/i.exec(file);
    return match ? match[1] : crypto.randomUUID();
  }
  async rejectSpool(kind, file, reason) {
    const from = path.join(this.stateDir, 'spool', kind, file);
    const toDir = path.join(this.stateDir, 'spool', 'rejected', kind);
    await mkdir(toDir);
    try { await fsp.rename(from, path.join(toDir, file)); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    this.log(`rejected ${kind} spool ${file}: ${reason}`);
  }
  spoolOwner(kind, payload) {
    // Raw hook files have not yet been authenticated; resolve their session.
    return (kind === 'events' && payload.prepared !== true
      ? this.sessions[payload.session]?.thread_id
      : payload.thread_id || this.sessions[payload.session]?.thread_id) || null;
  }
  spoolActive(kind) {
    this.activeSpoolThreads ||= new Map();
    if (!this.activeSpoolThreads.has(kind)) this.activeSpoolThreads.set(kind, new Set());
    return this.activeSpoolThreads.get(kind);
  }
  async drainSpool(kind) {
    this.spoolPasses ||= new Map();
    if (!this.spoolPasses.has(kind)) this.spoolPasses.set(kind, new Set());
    const passes = this.spoolPasses.get(kind), earlier = [...passes];
    const pass = this.runSpoolPass(kind, earlier);
    passes.add(pass);
    try { return await pass; } finally { passes.delete(pass); }
  }
  // Journaled worker results already in the private journal and not yet bound to a hub receipt.
  async pendingWorkerReports() {
    if (!this.comparison?.journal) return [];
    const { reports } = await this.comparison.journal.status();
    return reports.filter(report => report.kind === 'worker' && !report.result_id && !report.abandoned);
  }
  // The earliest unsent item for each thread across the ordinary card files and the journal. Order
  // is the stored time (file name or journal created_at), then journal before card, then identity.
  async spoolHeads(kind, dir, skipped = new Set(), index = new Map()) {
    const files = (await fsp.readdir(dir).catch(() => [])).filter(f => f.endsWith('.json')).sort();
    const heads = new Map();
    for (const file of files) {
      if (skipped.has(file)) continue;
      // Share tiny routing records between workers for this pass only. The
      // directory is listed again for new arrivals and dispatch reads the
      // current payload. Never retain prompts, transcripts or card bodies.
      if (!index.has(file)) index.set(file, readJson(path.join(dir, file), null).then(payload => {
        if (!payload) { index.delete(file); return null; }
        const { session, thread_id, prepared } = payload;
        return { session, thread_id, prepared };
      }));
      const route = await index.get(file);
      if (!route) continue;
      const owner = this.spoolOwner(kind, route);
      if (!heads.has(owner)) heads.set(owner, { file, key: [Number(/^(\d{1,15})-/.exec(file)?.[1] ?? 0), 1, this.deliveryId(file)] });
    }
    if (kind === 'cards') {
      const seen = new Set();
      for (const report of await this.pendingWorkerReports()) {
        const owner = report.scope?.thread_id || null;
        if (seen.has(owner)) continue;
        seen.add(owner);
        const key = [Number(report.created_at) || 0, 0, String(report.delivery_id)];
        const current = heads.get(owner);
        const earlier = !current || key[0] < current.key[0] || (key[0] === current.key[0] && key[1] < current.key[1]);
        if (earlier) heads.set(owner, { report, key });
      }
    }
    return heads;
  }
  async runSpoolPass(kind, earlier) {
    if (this.startingUp || !this.config.hub_url) return;
    const dir = path.join(this.stateDir, 'spool', kind);
    if (kind === 'events') {
      if (!this.legacySpoolRecovery) {
        this.legacySpoolRecovery = (async () => {
          const existing = [...await fsp.readdir(dir).catch(() => []), ...await fsp.readdir(path.join(this.stateDir, 'spool', 'staged-clears')).catch(() => [])];
          for (const session of Object.values(this.sessions)) {
            for (const event of [...(session.lead_input?.legacy_clears || [])]) {
              if (event?.delivery_id && !existing.some(file => file.endsWith(`-${event.delivery_id}.json`))) await this.spool('events', event);
            }
          }
        })().finally(() => { this.legacySpoolRecovery = null; });
      }
      await this.legacySpoolRecovery;
    }
    const active = this.spoolActive(kind), paused = new Set(), skipped = new Set(), index = new Map();
    let starts = 0;
    const worker = async () => {
      while (starts < 32) {
        const heads = await this.spoolHeads(kind, dir, skipped, index);
        // Rotate through eligible threads by name so a thread with a long queue cannot keep the slot.
        const eligible = [...heads].filter(([owner]) => !paused.has(owner) && !active.has(owner)).sort(([a], [b]) => String(a ?? '').localeCompare(String(b ?? '')));
        if (!eligible.length || starts >= 32 || active.size >= 2) return;
        this.spoolCursor ||= new Map();
        const cursor = this.spoolCursor.get(kind);
        const [owner, head] = (cursor === undefined ? eligible[0] : eligible.find(([name]) => String(name ?? '').localeCompare(String(cursor ?? '')) > 0)) || eligible[0];
        this.spoolCursor.set(kind, owner);
        active.add(owner);
        starts++;
        try {
          if (head.report) {
            const result = await this.relayComparisonWorkerResult(workerRelay(head.report), { reserved: true });
            // A refusal abandons the report, so the next one for the thread may go. Anything else waits.
            if (result.body?.spooled || result.status < 200 || (result.status >= 300 && ![400, 403, 409, 422].includes(result.status))) paused.add(owner);
          } else if (await fsp.stat(path.join(dir, head.file)).then(() => true, () => false)) {
            // Another pass may have removed its snapshot before this reservation.
            const outcome = await this.drainSpoolNow(kind, head.file, owner);
            if (outcome === 'reroute') continue;
            if (outcome === 'skip') skipped.add(head.file);
            else if (await fsp.stat(path.join(dir, head.file)).then(() => true, () => false)) paused.add(owner);
          }
        } finally {
          if (head.file) index.delete(head.file);
          active.delete(owner);
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (!starts && earlier.length) {
      await Promise.allSettled(earlier);
      await Promise.all([worker(), worker()]);
    }
  }
  // Retry every journaled worker result: the shared card pass sends them with the ordinary cards.
  async retryComparisonWorkerResults() { return this.drainSpool('cards'); }
  relayComparisonWorkerResult(payload, { reserved = false } = {}) {
    const inflight = this.comparisonWorkerRelays ||= new Map();
    const id = payload.delivery_id;
    const existing = inflight.get(id);
    if (existing) return existing;
    const relay = (async () => {
      const pending = { status: 202, body: { ok: true, spooled: true, id } };
      if (!this.config.hub_url) return pending;
      const active = this.spoolActive('cards');
      const owner = payload.thread_id || null;
      if (!reserved) {
        if (active.has(owner)) return pending;
        active.add(owner);
      }
      try {
        // Only the thread's earliest durable item goes: an older card or result sends first.
        const head = (await this.spoolHeads('cards', path.join(this.stateDir, 'spool', 'cards'))).get(owner);
        if (!head?.report || head.report.delivery_id !== id) return pending;
        const response = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/cards`, 'POST', { [HUB_HEADER]: await this.secret() }, payload, this.cardTimeoutMs, false, true);
        const body = JSON.parse(response.body || '{}');
        if (response.status >= 200 && response.status < 300) {
          const receipt = { delivery_id: id, worker_key: payload.comparison_result.key };
          await bindWorkerResult(this.comparison.journal, { receipt }, { status: response.status, body });
          return { status: response.status, body };
        }
        if ([400, 403, 409, 422].includes(response.status)) {
          await this.comparison.journal.rejectWorkerResult(payload.comparison_result.key);
          return { status: response.status, body: { error: 'comparison worker result refused' } };
        }
      } catch { /* The exact report and relay identity are already durable. */ }
      finally {
        if (!reserved) {
          active.delete(owner);
          this.drainSpool('cards').catch(error => this.log(error));
        }
      }
      return pending;
    })().finally(() => inflight.delete(id));
    inflight.set(id, relay);
    return relay;
  }
  async drainSpoolNow(kind, onlyFile = null, reservedOwner = undefined) {
    if (!this.config.hub_url) return;
    const dir = path.join(this.stateDir, 'spool', kind);
    const files = (await fsp.readdir(dir).catch(() => [])).filter(f => f.endsWith('.json') && (!onlyFile || f === onlyFile)).sort();
    const pausedThreads = new Set();
    for (const file of files) {
      const receivedAt = nowIso();
      let payload = await readJson(path.join(dir, file), null); if (!payload) continue;
      const threadId = this.spoolOwner(kind, payload);
      // A raw hook may have been prepared or its session replaced since
      // scheduling. Reacquire the correct thread before doing any work.
      if (reservedOwner !== undefined && threadId !== reservedOwner) return 'reroute';
      if (pausedThreads.has(threadId)) continue;
      if (!payload.delivery_id) {
        payload.delivery_id = this.deliveryId(file);
        if (kind !== 'events' || payload.prepared === true) await atomicWrite(path.join(dir, file), `${json(payload)}\n`);
      }
      if (kind === 'events' && payload.prepared !== true) {
        const spooledMatch = /^(\d{13,15})-/.exec(file);
        const spooledAt = spooledMatch ? Number(spooledMatch[1]) : null;
        try {
          const prepared = await this.hook(payload.session, payload, { spooled: true, receivedAt, receiptSource: 'raw-spool', deliveryId: payload.delivery_id, spooledAt, rawFile: file });
          if (prepared.deferred) return 'skip';
          if (prepared.consumed) { await fsp.rm(path.join(dir, file), { force: true }); continue; }
          if (prepared.ignored) { await this.rejectSpool(kind, file, 'event ignored by the live hook handler'); continue; }
          // An earlier preparation for the same source already owns its ID.
          payload = { ...prepared.event, delivery_id: prepared.event.delivery_id || payload.delivery_id };
        } catch (error) {
          if (error.retryVerifierReport) return 'skip';
          await this.rejectSpool(kind, file, error.message || String(error));
          continue;
        }
        await atomicWrite(path.join(dir, file), `${json(payload)}\n`);
      }
      try {
        const { prepared: ignoredPrepared, ...eventBody } = payload;
        const response = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${kind === 'staged-clears' ? 'events' : kind}`, 'POST', { [HUB_HEADER]: await this.secret() }, (kind === 'events' || kind === 'staged-clears') ? eventBody : payload, this.cardTimeoutMs, false, true);
        const trackedClear = (kind === 'events' || kind === 'staged-clears') && payload.type === 'prompt-cleared' && Boolean(payload.legacy_prompt_id);
        if (response.status >= 200 && response.status < 300) {
          if (trackedClear) {
            let answer = null;
            try { answer = JSON.parse(response.body || 'null'); } catch { answer = null; }
            const idMatches = Boolean(
              answer && typeof answer === 'object' && !Array.isArray(answer) &&
              (answer.legacy_prompt_id === undefined || answer.legacy_prompt_id === payload.legacy_prompt_id) &&
              (answer.delivery_id === undefined || answer.delivery_id === payload.delivery_id)
            );
            if (idMatches && answer.delivery_id === payload.delivery_id && answer.staged === true && kind === 'events') {
              const stagedDir = path.join(this.stateDir, 'spool', 'staged-clears');
              await mkdir(stagedDir);
              await fsp.rename(path.join(dir, file), path.join(stagedDir, file));
              continue;
            }
            if (!idMatches || answer.staged === true || (answer.applied !== true && answer.superseded !== true)) return 'skip';
            await this.withSessionLock(payload.session, () => this.withHookLock(payload.session, async () => {
              const sess = this.sessions[payload.session];
              const li = sess?.lead_input;
              if (!li?.legacy_clears?.some(e => e.delivery_id === payload.delivery_id && e.legacy_prompt_id === payload.legacy_prompt_id)) return;
              li.legacy_clears = li.legacy_clears.filter(e => !(e.delivery_id === payload.delivery_id && e.legacy_prompt_id === payload.legacy_prompt_id));
              if (!li.legacy_clears.length && !sess.prompt_open && !li.legacy_prompt_pending && !li.legacy_prompt_id) {
                leadInput.markLegacyClearAcknowledged(sess);
              }
              await this.persistSessions();
            }));
          }
          if (kind === 'cards') await this.sudo.accepted(payload);
          if (kind === 'events' && payload.type === 'verifier-report-unresolved') await this.verifierReports.acknowledge(payload);
          if (kind === 'events' && payload.structured_stop === true) await acknowledgeStructuredCompletion(this, payload);
          await fsp.unlink(path.join(dir, file));
          if (kind === 'events' && payload.type === 'prompt-cleared' && !payload.legacy_prompt_id) {
            await this.settleUntrackedPromptClear(payload.session);
          }
          continue;
        }
        if (response.status >= 400 && response.status < 500) {
          if (trackedClear) return 'skip';
          let reason = `hub refused (${response.status})`;
          try { reason = JSON.parse(response.body || '{}').error || reason; } catch { /* keep status */ }
          if (kind === 'cards') await this.sudo.dropped(payload);
          await this.rejectSpool(kind, file, reason);
          continue;
        }
      } catch {
        // The original file and delivery id are retained for the next drain.
      }
      // A slow hub operation for one thread must not hold up another thread's ready event.
      pausedThreads.add(threadId);
    }
  }
  verifierReportCandidate(current, adapter, event, { rawFile, deliveryId, stagedAt, receivedAt }) {
    if (event.type !== 'turn-ended' || event.structured_stop || event.prepared === true
        || !current.session_instance || event.session_instance !== current.session_instance
        || event.origin?.account !== current.account || event.origin?.generation !== (current.pane_generation || 1)
        || isTurnSuppressed(current, event)) return null;
    const evidence = event.source_evidence;
    if (evidence && (evidence.session !== current.name || evidence.session_instance !== current.session_instance
        || evidence.provider !== current.cli || evidence.account !== current.account
        || evidence.pane_generation !== (current.pane_generation || 1))) return null;
    const observedAt = Date.parse(evidence?.observed_at || event.observed_at || event.hook_timing?.bridge_started_at || receivedAt);
    const paneStartedAt = current.pane_started_ms ?? Date.parse(current.relaunched_at || current.created_at);
    if (!Number.isFinite(observedAt) || (Number.isFinite(paneStartedAt) && observedAt < paneStartedAt)
        || (Number.isFinite(stagedAt) && observedAt > stagedAt + 1000)) return null;
    const paneId = /^%\d+$/.test(evidence?.pane_id) ? evidence.pane_id : null;
    if (paneId) {
      const pane = this.tmux(['display-message', '-p', '-t', `=${current.name}`, '#{pane_id}']);
      if (pane.ok && pane.stdout.trim() && pane.stdout.trim() !== paneId) return null;
    }
    const source = adapter.originalTurnObservation(current, event);
    if (!source || (deliveryId && !/^[a-zA-Z0-9._-]{1,128}$/.test(deliveryId))) return null;
    return {
      rawFile, eventId: deliveryId, observedAt, stagedAt, paneId,
      sourceId: typeof event.source_id === 'string' ? event.source_id.slice(0, 256) : null,
      source: { ...source, observedAt, paneStartedAt: Number.isFinite(paneStartedAt) ? paneStartedAt : null },
    };
  }

  async verifierReportRawStops(current, adapter, incoming = null) {
    const dir = path.join(this.stateDir, 'spool', 'events');
    const files = await fsp.readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const rows = [];
    for (const filename of files) {
      const match = /^(\d{13,15})-.*?([a-f0-9-]{36})\.json$/i.exec(filename);
      if (!match) continue;
      const payload = filename === incoming?.rawFile ? incoming.event : await readJson(path.join(dir, filename), null)
        .catch(error => { if (error instanceof SyntaxError) return null; throw error; });
      if (payload?.session !== current.name || payload.prepared === true) continue;
      const stagedAt = Number(match[1]);
      const candidate = this.verifierReportCandidate(current, adapter, payload, {
        rawFile: filename, deliveryId: payload.delivery_id || match[2], stagedAt,
        receivedAt: new Date(stagedAt).toISOString(),
      });
      if (!candidate) continue;
      const stat = await fsp.stat(path.join(dir, filename), { bigint: true }).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (stat) rows.push({ ...candidate, rawTime: stat.mtimeNs });
    }
    rows.sort((a, b) => a.stagedAt - b.stagedAt
      || (a.rawTime < b.rawTime ? -1 : a.rawTime > b.rawTime ? 1 : a.rawFile.localeCompare(b.rawFile)));
    return rows;
  }

  // Notify normally stages a raw row before its live POST. Match that receipt so the
  // direct request and offline replay share the filename's delivery ID.
  async stageRawEvent(current, event, candidate, rows) {
    const staged = candidate.sourceId && rows.find(row => row.sourceId === candidate.sourceId
      && row.source.turnId === candidate.source.turnId && row.source.sessionId === candidate.source.sessionId);
    if (staged) {
      // The bridge fsyncs the file before renaming. Persist its directory entry before acknowledgment.
      await syncReportDirectory(path.join(this.stateDir, 'spool', 'events'));
      return;
    }
    const { delivery_id: ignoredId, ...payload } = event;
    await this.spool('events', {
      ...payload, prepared: false, session: current.name, observed_at: new Date(candidate.observedAt).toISOString(),
    }, { durable: true });
  }

  async admitVerifierReportStop(current, adapter, binding, event, receipt) {
    const raw = receipt.receiptSource === 'raw-spool';
    if (!raw && receipt.receiptSource !== 'direct') return { ignored: true };
    if (this.archiveInputClosed(current.thread_id)) return raw ? { deferred: true } : { ignored: true };
    const paused = current.status === 'stopped' || current.end_reason || current.archived_pending || current.compacting || current.status === 'switching';
    if (paused && !raw) return { ignored: true };
    if (raw && !receipt.rawFile) return { ignored: true };
    const release = this.archiveConfirmed.enterAdmission(current.thread_id);
    try {
      let record = await this.verifierReports.reserve(current, binding, null);
      const original = record || await this.verifierReports.find(current.thread_id, binding);
      if (original && !sameLaunch(original, current)) {
        if (!raw || original.raw_file !== receipt.rawFile || original.event_id !== receipt.deliveryId
            || event.session_instance !== original.launch.instance || event.origin?.generation !== original.launch.generation
            || event.origin?.account !== original.launch.account || (event.source_id || null) !== original.source_id) return { ignored: true };
        // A later pane may not promote this Stop against its own state. Keep
        // the earlier reservation until its proof or unresolved notice relays.
        return await this.settlePausedVerifierStop(original);
      }
      if (record && !sameLaunch(record, current)) return { ignored: true };
      const originalRaw = raw && record?.event_id === receipt.deliveryId && record.raw_file === receipt.rawFile;
      if (paused && !originalRaw) return { ignored: true };
      const candidate = this.verifierReportCandidate(current, adapter, event, {
        ...receipt, stagedAt: receipt.spooledAt ?? Date.now(),
        receivedAt: raw && receipt.spooledAt !== null ? new Date(receipt.spooledAt).toISOString() : receipt.receivedAt,
      });
      const source = record?.source;
      const changed = originalRaw && candidate && source && (record.launch.pane_id !== candidate.paneId
        || record.source_id !== candidate.sourceId || record.observed_at !== candidate.observedAt
        || source.sessionId !== candidate.source.sessionId || source.turnId !== candidate.source.turnId
        || source.cwd !== candidate.source.cwd || source.accountDir !== candidate.source.accountDir
        || source.baseline !== candidate.source.baseline);
      if (!candidate || changed) {
        if (originalRaw && record.phase === 'reserved') {
          record.phase = 'invalid';
          await this.verifierReports.save(record);
        }
        return { ignored: true };
      }
      if (paused) return await this.settlePausedVerifierStop(record);
      if (record?.phase === 'invalid') {
        // A previous pass may have died between the durable invalidation and raw rejection.
        await this.rejectSpool('events', record.raw_file, 'original verifier Stop failed source verification');
      }
      if (!raw) {
        if (!record || ['reserved', 'exhausting', 'invalid'].includes(record.phase)) {
          const previous = await this.verifierReportRawStops(current, adapter);
          if (this.archiveInputClosed(current.thread_id)) return { ignored: true };
          await this.stageRawEvent(current, event, candidate, previous);
          if (!record || record.phase === 'invalid') {
            const rows = await this.verifierReportRawStops(current, adapter);
            if (this.archiveInputClosed(current.thread_id)) return { ignored: true };
            await this.verifierReports.reserve(current, binding, rows[0]);
          }
        }
        // A matching bridge may still own its staged file while a relay is in flight.
        return { deferred: true, drainEvents: true };
      }
      if (!record || record.phase === 'invalid') {
        const rows = await this.verifierReportRawStops(current, adapter, { event, rawFile: receipt.rawFile });
        if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
        record = await this.verifierReports.reserve(current, binding, rows[0]);
      }
      if (!record || !sameLaunch(record, current) || this.archiveInputClosed(current.thread_id)) return { deferred: true };
      if (record.event_id !== receipt.deliveryId || record.raw_file !== receipt.rawFile) {
        return ['reserved', 'exhausting'].includes(record.phase) ? { deferred: true } : { ignored: true };
      }
      if (record.phase === 'unresolved' || record.phase === 'expired') return { consumed: true };
      if (record.phase === 'invalid') return { ignored: true };
      if (record.phase === 'reserved') {
        if (current.prompt_open) return { deferred: true };
        const result = await this.verifierReports.probe(record);
        if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
        if (result.state === 'unresolved') {
          record.phase = 'invalid';
          await this.verifierReports.save(record);
          return { ignored: true };
        }
        if (result.proof) {
          const turnSeq = (current.turn_end_seq || 0) + 1;
          // Keep ordinary usage and model evidence at the original terminal offset.
          const view = { ...current, codex_thread_id: record.source.sessionId, source_transcript: record.source.file, protected_submit: null };
          const facts = await adapter.onTurnEnded(view, event, { sourceEnd: result.proof.end });
          if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
          const reading = facts.reading && { ...facts.reading, account: current.account };
          if (reading) {
            if (reading.reached) reading.limited_until = limitedUntil(reading);
            delete reading.reached;
          }
          const modelEvidence = facts.model_evidence && {
            ...facts.model_evidence, account: current.account, generation: record.launch.generation,
            ...(isSafeEffort(current.effort) ? { launch_effort: current.effort } : {}),
          };
          record.usage_offset = view.usage_offset;
          record.completion = {
            type: 'turn-ended', thread_id: record.thread_id, session: record.session, prepared: true,
            session_instance: record.launch.instance, pane_generation: record.launch.generation, turn_end_seq: turnSeq,
            turn_id: record.source.turnId, delivery_id: record.event_id, report_lookup: { event_id: record.event_id }, binding: record.binding,
            ...(reading ? { reading } : {}), ...(modelEvidence ? { model_evidence: modelEvidence } : {}),
          };
          record.phase = 'completed';
          await this.verifierReports.save(record);
        } else {
          if (this.verifierReports.now() < record.retry_until) return { deferred: true };
          await this.verifierReports.prepareExhaustion(record, result.reason);
        }
      }
      if (record.phase === 'exhausting') {
        return await this.settlePausedVerifierStop(record);
      }
      if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
      current.codex_thread_id = record.source.sessionId;
      current.source_transcript = record.source.file;
      current.turn_end_seq = Math.max(current.turn_end_seq || 0, record.completion.turn_end_seq);
      current.forwarded_turn_end_seq = Math.max(current.forwarded_turn_end_seq || 0, record.completion.turn_end_seq);
      current.turn_active = false;
      if (Number.isSafeInteger(record.usage_offset)) current.usage_offset = Math.max(current.usage_offset || 0, record.usage_offset);
      if (record.completion.reading) current.last_reading = record.completion.reading;
      const effort = record.completion.model_evidence?.source_effort;
      if (isSafeEffort(effort)) current.source_effort = effort;
      this.idleSince?.delete(current.name);
      await this.readSteps(current, { spoolOnly: true, flush: true, deferPersist: true, sourceEnd: record.proof.end });
      current.steps_state = { open: {}, yielded: null };
      await this.persistSessions();
      return { ok: true, event: record.completion };
    } catch (error) {
      error.retryVerifierReport = true;
      throw error;
    } finally { release(); }
  }

  async settlePausedVerifierStop(record) {
    if (this.archiveInputClosed(record.thread_id)) return { deferred: true };
    if (record.phase === 'invalid') return { ignored: true };
    if (record.phase === 'completed') return { ok: true, event: record.completion };
    if (record.phase === 'reserved') {
      if (this.verifierReports.now() < record.retry_until) return { deferred: true };
      await this.verifierReports.prepareExhaustion(record, 'Original verifier could not complete source recovery.');
    }
    if (record.phase === 'exhausting') {
      const dir = path.join(this.stateDir, 'spool', 'events');
      await this.verifierReports.finishExhaustion(record, (file, notice) => writeReportFile(path.join(dir, file), `${json({ ...notice, prepared: true })}\n`));
    }
    return { consumed: true };
  }

  async hook(session, event, { spooled = false, receivedAt = null, receiptSource = null, deliveryId = null, spooledAt = null, rawFile = null, lockHeld = false, connectorCursor = null, stoppedReconcile = false, stableIdleTurnId = null } = {}) {
    const current = this.managed(session);
    if (current.transport === 'native') return { ignored: true };
    const adapter = adapters[current.cli];
    const rawOrigin = event?.origin;
    const stampedOrigin = rawOrigin && typeof rawOrigin.account === 'string' && rawOrigin.account && Number.isInteger(rawOrigin.generation) && rawOrigin.generation >= 1 ? { account: rawOrigin.account, generation: rawOrigin.generation } : null;
    let hookTiming = null;
    try {
      const canonicalReceivedAt = sanitizeIsoTimestamp(receivedAt);
      const validSource = spooled ? (receiptSource === 'raw-spool' ? 'raw-spool' : null) : (receiptSource === 'direct' ? 'direct' : null);
      if (!adapter?.turnPoller && canonicalReceivedAt && validSource && event?.hook_timing && typeof event.hook_timing === 'object' && !Array.isArray(event.hook_timing)) {
        const candidate = sanitizeHookTiming(event.hook_timing, {
          provider: current.cli,
          machine_received_at: canonicalReceivedAt,
          receipt_source: validSource,
        });
        if (candidate && isTimingConsistent(current.cli, candidate.provider_event, event.type)) {
          hookTiming = candidate;
        }
      }
    } catch {
      hookTiming = null;
    }
    if (hookTiming) {
      try {
        this.traceLogger.log('receipt', {
          session,
          ...(deliveryId ? { delivery_id: deliveryId } : {}),
          hook_timing: hookTiming,
        });
      } catch { /* diagnostics must never disrupt hook handling */ }
    }
    const runHook = async (initializeObservation = null) => {
      const current = this.managed(session);
      const adapter = adapters[current.cli];
      if (initializeObservation && !leadInput.initializeBindingMatches(current, initializeObservation.stage)) return { deferred: true };
      const rawBridge = spooled && receiptSource === 'raw-spool';
      const hasLaunchStamp = typeof event.session_instance === 'string';
      const matchesLaunch = hasLaunchStamp && event.session_instance === current.session_instance;
      const verifiedBridgeLaunch = matchesLaunch && (rawBridge || receiptSource === 'direct');
      const currentGeneration = current.pane_generation || 1;
      const matchesCurrentPane = stampedOrigin?.account === (current.account || defaultAccount(current.cli))
        && stampedOrigin?.generation === currentGeneration;
      const verifiedRawLaunch = rawBridge && matchesLaunch && matchesCurrentPane;
      const isTerminalHook = ['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type);
      const verifierBinding = event.type === 'turn-ended' && current.hook_transport !== 'structured-stop'
        && adapter?.originalTurnObservation && adapter.readOriginalTurn && verifierReportBinding(current);
      if (verifierBinding) {
        return this.admitVerifierReportStop(current, adapter, verifierBinding, event, {
          receivedAt, receiptSource, deliveryId, spooledAt, rawFile,
        });
      }
      if (rawBridge && hasLaunchStamp && !matchesLaunch) return { ignored: true };
      if (isTerminalHook && isTurnSuppressed(current, event)) {
        return { ignored: true };
      }
      const publish = async forwarded => {
        if (spooled) return { ok: true, event: forwarded };
        if (event.type === 'internal_agent' || this.emitEvent === MachineService.prototype.emitEvent) {
          await this.spool('events', forwarded);
          return { ok: true, drainEvents: true, waitDrain: event.type !== 'internal_agent' };
        }
        return { ok: true, emit: forwarded };
      };
      const forwardSourcePaneTurn = async (sourcePane) => {
        const sourceView = {
          name: current.name,
          role: current.role,
          cli: current.cli,
          thread_id: current.thread_id,
          account: sourcePane.account,
          account_dir: sourcePane.account_dir,
          codex_thread_id: sourcePane.codex_thread_id,
          source_transcript: sourcePane.source_transcript,
          usage_offset: sourcePane.usage_offset || 0,
          pane_baseline: sourcePane.pane_baseline,
          model: sourcePane.model,
          command: sourcePane.command,
          effort: sourcePane.effort,
          pane_generation: sourcePane.generation,
        };
        const result = await adapter.onTurnEnded(sourceView, event);
        if (result.ignored) return { ignored: true };
        sourcePane.usage_offset = sourceView.usage_offset || 0;
        let ev = { ...event };
        if (result.model_evidence) {
          ev = {
            ...ev,
            model_evidence: {
              ...result.model_evidence,
              account: sourcePane.account,
              generation: sourcePane.generation,
              ...(isSafeEffort(sourcePane.effort) ? { launch_effort: sourcePane.effort } : {}),
            },
          };
        }
        if (result.reading) {
          const { reached, ...reading } = result.reading;
          reading.account = sourcePane.account;
          if (reached) reading.limited_until = limitedUntil(reading);
          ev = { ...ev, reading };
        }
        const { session: _s, thread_id: _t, delivery_id: _d, hook_timing: _h, origin: _o, ...rest } = ev;
        const forwarded = { ...rest, session, thread_id: current.thread_id, prepared: true, pane_generation: sourcePane.generation, ...(hookTiming ? { hook_timing: hookTiming } : {}) };
        await this.persistSessions();
        return publish(forwarded);
      };
      if (current.status === 'switching') {
        if (current.role === 'lead' && typeof adapter?.onTurnEnded === 'function' && event.type === 'turn-ended' && stampedOrigin) {
          const runningSw = Object.values(current.switches || {}).find(sw => sw?.state === 'running');
          if (runningSw?.source_pane && stampedOrigin.account === runningSw.source_pane.account && stampedOrigin.generation === runningSw.source_pane.generation) {
            return forwardSourcePaneTurn(runningSw.source_pane);
          }
        }
        return { ignored: true };
      }
      if (current.role === 'lead' && typeof adapter?.onTurnEnded === 'function' && event.type === 'turn-ended' && stampedOrigin && current.previous_pane && stampedOrigin.account === current.previous_pane.account && stampedOrigin.generation === current.previous_pane.generation) {
        return forwardSourcePaneTurn(current.previous_pane);
      }
      // An invalid current or future origin cannot advance the completion sequence.
      // Historical pane evidence still follows the existing report path.
      if (verifiedBridgeLaunch && isTerminalHook && stampedOrigin && stampedOrigin.generation >= currentGeneration
        && !matchesCurrentPane) return { ignored: true };
      if (event.type === 'internal_agent') {
        const payload = adapter.internalAgentHook?.(event.payload);
        if (!payload) return { ignored: true };
        event = { type: 'internal_agent', payload };
      }
      if (current.compacting) {
        if (['turn-ended', 'prompt'].includes(event.type)) return { ignored: true };
        if (['turn-failed', 'limit-hit'].includes(event.type)) {
          const live = this.liveTmux();
          let busy = current.status !== 'stopped' && (!live || live.has(session));
          if (busy) { try { busy = !adapter.compactReady(current, this.pane(session)); } catch { busy = true; } }
          if (busy) {
            current.compacting.cancelling = true; current.compacting.error = event.error || 'compaction failed';
            await this.persistSessions(); this.clearCompactionInput(session); if (!this.recoveringCompactions) this.watchCompaction(session);
            return { ignored: true };
          }
          this.stopCompactionWatcher(session); current.compacting = null; current.context_tokens = adapter.contextTokens(current);
          await this.persistSessions();
          const forwarded = { type: 'compact-ended', session, thread_id: current.thread_id, ok: false, error: event.error || 'compaction failed', context_tokens: current.context_tokens, prepared: true };
          return publish(forwarded);
        }
      }
      const enrolled = isSessionEnrolled(current);
      if (event.type === 'prompt' && enrolled) {
        const obs = await this.leadTerminal.onUnscopedPromptNotificationLocked(current, null, adapter);
        return { ignored: true, relayTerminal: Boolean(obs?.relayNeeded) };
      }
      const sourceId = typeof event.source_id === 'string' && event.source_id ? event.source_id : null;
      if (enrolled && isTerminalHook && sourceId) {
        if (current.lead_input.retired_candidates?.[sourceId]) return { ignored: true };
        const preparedReplay = current.lead_input.prepared_completions?.[sourceId];
        if (preparedReplay) return publish(preparedReplay.event);
      }
      if (isTerminalHook && !enrolled && current.idle_backstop) {
        const backstop = current.idle_backstop;
        delete current.idle_backstop;
        if (event.type === 'turn-ended' && backstop.submitted_since && !hasActiveManagedState(current)) {
          // Claude shows "working" while a valid Stop is still being handled, so it proves the earlier turn
          // from its transcript; other CLIs use the working screen.
          let late = false;
          if (typeof adapter.stopIsFromEarlierTurn === 'function') {
            try { late = (await adapter.stopIsFromEarlierTurn(current, event)) === true; } catch {}
          } else {
            let observation = null;
            try { observation = await adapter.observeTerminalState?.(current, this.pane(session)); } catch {}
            late = observation?.run?.active === true;
          }
          if (late) { this.log(`dropped late turn end for ${session}`); return { ignored: true }; }
        }
      }
      if (isTerminalHook && !enrolled) {
        current.turn_end_seq = (current.turn_end_seq || 0) + 1;
      }
      const priorUsageOffset = current.usage_offset;
      if (isTerminalHook && adapter.beforeTurnEvent) event = await adapter.beforeTurnEvent(this, current, event);
      if (isTerminalHook && event.transcript_path) {
        current.source_transcript = event.transcript_path;
        await this.copyTranscript(current, event.transcript_path);
      }
      const turnEndedResult = (event.type === 'turn-ended' && adapter.onTurnEnded)
        ? await adapter.onTurnEnded(current, event)
        : null;
      if (turnEndedResult?.ignored) {
        current.usage_offset = priorUsageOffset;
        return { ignored: true };
      }
      const liPrep = enrolled && isTerminalHook
        ? await leadInput.prepareCompletionForHook(this, current,
          turnEndedResult?.reading ? { ...event, reading: turnEndedResult.reading } : event, adapter, {
            receivedAt, deliveryId, limitedUntil, defaultAccount, stableIdleTurnId, initializeObservation,
            canStageInitialize: !lockHeld && !stoppedReconcile && !initializeObservation,
            // The second pass holds both locks. Reconcile a verified offline
            // launch here so its original spool file owns the completion.
            stoppedReconcile: lockHeld || stoppedReconcile || Boolean(verifiedRawLaunch && initializeObservation),
          })
        : null;
      if (liPrep?.ignored) {
        current.usage_offset = priorUsageOffset;
        return { ignored: true };
      }
      if (liPrep?.deferred) {
        current.usage_offset = priorUsageOffset;
        if (liPrep.initializeStage) {
          if (!event.source_id) event = { ...event, source_id: liPrep.sourceId };
          return { initializeStage: liPrep.initializeStage };
        }
        return { deferred: true };
      }
      if (liPrep?.replay) {
        current.usage_offset = priorUsageOffset;
        return publish(liPrep.event);
      }
      const turnEndSeq = isTerminalHook ? (enrolled ? (current.turn_end_seq = (current.turn_end_seq || 0) + 1) : current.turn_end_seq) : null;
      if (!isTerminalHook && adapter.beforeTurnEvent) event = await adapter.beforeTurnEvent(this, current, event);
      if (!isTerminalHook && event.transcript_path) { current.source_transcript = event.transcript_path; await this.copyTranscript(current, event.transcript_path); }
      let eventGeneration = null;
      let matchedGeneration = null;
      const compTurnId = liPrep?.compTurnId || null;
      const activeTurnId = current.lead_input?.active_turn_id || null;
      const isDelayedPredecessor = Boolean(
        enrolled &&
        ((activeTurnId && compTurnId && compTurnId !== activeTurnId) ||
         (liPrep?.matchedReceipts?.length === 0 && activeTurnId) ||
         (stampedOrigin && stampedOrigin.generation !== (current.pane_generation || 1)))
      );
      if (event.type === 'turn-ended') {
        const result = turnEndedResult || {};
        if (hasActiveManagedState(current)) matchedGeneration = await correlateGenuineHook(this, current, event, adapter, { skipInvalidateOnMismatch: isDelayedPredecessor });
        if (connectors.manifest(current.cli)?.capabilities.steps) {
          await this.readSteps(current, enrolled ? { spoolOnly: true, flush: true, deferPersist: true } : { spoolOnly: true, flush: true });
          // The hub closes any still-running steps at the turn boundary.
          current.steps_state = { open: {}, yielded: null };
        }
        if (Number.isInteger(result.context_tokens) && result.context_tokens > 0) { current.context_tokens = result.context_tokens; event = { ...event, context_tokens: result.context_tokens }; }
        let provenOrigin = false, evidenceAccount = null, evidenceGeneration = null;
        if (stampedOrigin) {
          provenOrigin = true; evidenceAccount = stampedOrigin.account; evidenceGeneration = stampedOrigin.generation;
        } else if (!spooled) {
          provenOrigin = true; evidenceAccount = current.account || defaultAccount(current.cli); evidenceGeneration = current.pane_generation || 1;
        } else {
          const root = adapter.usual ? path.resolve(current.account_dir || adapter.usual()) : (current.account_dir ? path.resolve(current.account_dir) : '');
          const transcript = event.transcript_path || current.source_transcript;
          const matchingRollout = !!(root && transcript && !path.relative(root, path.resolve(transcript)).startsWith('..'));
          const paneStartMs = Number.isFinite(current.pane_started_ms) ? current.pane_started_ms : Date.parse(current.relaunched_at || current.created_at || '');
          const eventMs = sanitizeIsoTimestamp(event.hook_timing?.bridge_started_at) ? Date.parse(event.hook_timing.bridge_started_at) : (Number.isFinite(spooledAt) ? spooledAt : NaN);
          const gen = current.pane_generation || 1;
          if (matchingRollout && ((gen === 1 && !current.relaunched_at) || (Number.isFinite(paneStartMs) && Number.isFinite(eventMs) && eventMs >= paneStartMs))) {
            provenOrigin = true; evidenceAccount = current.account || defaultAccount(current.cli); evidenceGeneration = gen;
          }
        }
        eventGeneration = stampedOrigin ? stampedOrigin.generation : (provenOrigin ? evidenceGeneration : (current.pane_generation || 1));
        if (result.model_evidence && provenOrigin) {
          const isCurrentPane = evidenceAccount === (current.account || defaultAccount(current.cli)) && evidenceGeneration === (current.pane_generation || 1);
          const launchEffort = isCurrentPane
            ? current.effort
            : (current.previous_pane && evidenceAccount === current.previous_pane.account && evidenceGeneration === current.previous_pane.generation
              ? current.previous_pane.effort
              : null);
          event = {
            ...event,
            model_evidence: {
              ...result.model_evidence,
              account: evidenceAccount,
              generation: evidenceGeneration,
              ...(isSafeEffort(launchEffort) ? { launch_effort: launchEffort } : {}),
            },
          };
          if (isSafeEffort(result.model_evidence.source_effort) && isCurrentPane) {
            current.source_effort = result.model_evidence.source_effort;
          }
        }
        if (result.submission && result.submission.id && (result.submission.state === 'done' || result.submission.state === 'aborted')) {
          if (current.accepted_submits?.[result.submission.id]) {
            current.accepted_submits[result.submission.id].state = result.submission.state;
            current.accepted_submits[result.submission.id].accepted = true;
          }
          if (current.protected_submit?.id === result.submission.id) current.protected_submit.state = result.submission.state;
          if (current.protected_submits) delete current.protected_submits[result.submission.id];
          event = { ...event, submission: { id: result.submission.id, state: result.submission.state } };
        }
        if (current.codex_thread_id && current.source_transcript && current.protected_submits) {
          for (const [pendingId, boundary] of Object.entries(current.protected_submits)) {
            if (!boundary || (!boundary.unbound && boundary.thread_id && boundary.transcript_path)) continue;
            boundary.unbound = false;
            boundary.thread_id = current.codex_thread_id;
            boundary.transcript_path = current.source_transcript;
            if (!Number.isInteger(boundary.offset)) boundary.offset = 0;
            if (current.protected_submit?.id === pendingId && current.protected_submit.created_at) boundary.created_at = current.protected_submit.created_at;
          }
        }
        if (current.protected_submits && typeof adapter?.submissionOutcome === 'function') {
          for (const [pendingId, boundary] of Object.entries(current.protected_submits)) {
            if (pendingId === result.submission?.id) continue;
            const outcome = await adapter.submissionOutcome({ ...current, protected_submit: boundary });
            if (outcome && outcome.id === pendingId && (outcome.state === 'done' || outcome.state === 'aborted')) {
              if (current.accepted_submits?.[pendingId]) current.accepted_submits[pendingId].state = outcome.state;
              if (current.protected_submit?.id === pendingId) current.protected_submit.state = outcome.state;
              delete current.protected_submits[pendingId];
            }
          }
        }
        if (result.reading) {
          const { reached, ...reading } = result.reading;
          const isCurrentPane = !stampedOrigin || (stampedOrigin.account === (current.account || defaultAccount(current.cli)) && stampedOrigin.generation === (current.pane_generation || 1));
          reading.account = stampedOrigin ? stampedOrigin.account : (current.account || defaultAccount(current.cli));
          if (reached) reading.limited_until = limitedUntil(reading);
          if (isCurrentPane && !isDelayedPredecessor && (!spooled || provenOrigin)) current.last_reading = reading;
          event = { ...event, reading };
        }
      }
      if (['turn-failed', 'limit-hit'].includes(event.type) && !isDelayedPredecessor) invalidateManagedTurn(current, event.type);
      if (['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type)) {
        if (!enrolled) {
          current.forwarded_turn_end_seq = turnEndSeq;
          if (current.restart_submit?.turn_end_seq === null) current.restart_submit.turn_end_seq = turnEndSeq;
          await this.settleFollowUpdatesOnTurnEnd(current, event, turnEndedResult);
          this.idleSince?.delete(session);
          if (!leadInput.isFollowUpdateFenced(current)) current.turn_active = false;
          await this.persistSessions();
        }
      }
      if (event.type === 'usage-source') {
        const reading = connectors.manifest(current.cli).capabilities.usageEvents ? adapter.usageFrom(event.payload) : null;
        if (!reading) return { ignored: true };
        reading.account = current.account || defaultAccount(current.cli);
        current.last_reading = reading; await this.persistSessions();
        event = { type: 'usage', reading };
      }
      if (event.type === 'limit-hit' && !enrolled) event = { ...event, limited_until: limitedUntil(current.last_reading) };
      if (event.type === 'prompt' && event.notification_type !== 'permission_prompt') return { ignored: true };
      const { session: ignoredSession, thread_id: ignoredThread, delivery_id: ignoredDelivery, hook_timing: ignoredHookTiming, origin: ignoredOrigin, legacy_prompt_id: ignoredLegacyPromptId, session_instance: ignoredInstance, ...rest } = event;
      // An offline bridge preserves the launch only when it proved the original pane.
      // Prepared event replays retain their original identity.
      const completionLaunch = (!spooled || verifiedRawLaunch) && event.type === 'turn-ended' && current.session_instance
        && eventGeneration === current.pane_generation ? { session_instance: current.session_instance } : {};
      const forwarded = { ...rest, ...completionLaunch, session, thread_id: current.thread_id, prepared: true, ...(hookTiming ? { hook_timing: hookTiming } : {}), ...(turnEndSeq !== null ? { turn_end_seq: turnEndSeq } : {}), ...(eventGeneration !== null ? { pane_generation: eventGeneration } : {}), ...(matchedGeneration ? { generation: matchedGeneration } : {}), ...(liPrep?.extra || {}) };
      let relayTerminal = false;
      let cursorCommitted = false;
      if (liPrep?.commitPrepared) {
        liPrep.commitPrepared(forwarded, {
          applyExtra: () => {
            current.forwarded_turn_end_seq = turnEndSeq;
            if (current.restart_submit?.turn_end_seq === null) current.restart_submit.turn_end_seq = turnEndSeq;
            if (connectorCursor && typeof connectorCursor === 'object') {
              if (connectorCursor.kimi_last_turn !== undefined && (current.kimi_last_turn === undefined || current.kimi_last_turn < connectorCursor.kimi_last_turn)) {
                current.kimi_last_turn = connectorCursor.kimi_last_turn;
              }
              if (Number.isInteger(connectorCursor.kimi_offset) && (current.kimi_offset || 0) < connectorCursor.kimi_offset) {
                current.kimi_offset = connectorCursor.kimi_offset;
              }
              if (connectorCursor.kimi_log_id) {
                current.kimi_log_id = connectorCursor.kimi_log_id;
              }
              cursorCommitted = true;
            }
            const stillHasActiveTurn = Boolean(
              current.lead_input?.active_turn_id ||
              Object.values(current.lead_input?.receipts || {}).some(r => r && r.disposition === 'accepted' && r.turn_state !== 'ended')
            );
            if (!stillHasActiveTurn) {
              this.idleSince?.delete(session);
              current.turn_active = false;
            }
          },
        });
        // A permission prompt that a model picker covers is a second tracked prompt with its own hold.
        for (const activePrompt of [current.lead_terminal?.active_prompt, current.lead_terminal?.held_prompt]) {
          if (!activePrompt) continue;
          const clearRes = await this.leadTerminal.clearPromptIfOwnedLocked(current, {
            prompt_id: activePrompt.id,
            pane_generation: forwarded.pane_generation ?? activePrompt.pane_generation,
            turn_id: forwarded.receipt_turn_id ?? null,
            epoch: activePrompt.epoch,
            reason: event.type,
          });
          if (clearRes?.relayNeeded) relayTerminal = true;
        }
        await this.persistSessions();
      }
      if (event.type === 'prompt') {
        if (!enrolled && !current.prompt_open && leadInput.isLeadInputEligible(current, this.manifestFor(current.cli), adapter)) {
          const li = leadInput.ensureLeadInputState(current);
          li.legacy_prompt_id = crypto.randomUUID();
          li.legacy_prompt_generation = forwarded.pane_generation ?? null;
          const previous = Date.parse(li.legacy_prompt_observed_at || '');
          li.legacy_prompt_observed_at = new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0)).toISOString();
        }
        if (!enrolled && current.lead_input?.legacy_prompt_id) {
          forwarded.legacy_prompt_id = current.lead_input.legacy_prompt_id;
          if (current.lead_input.legacy_prompt_observed_at) forwarded.observed_at = current.lead_input.legacy_prompt_observed_at;
        }
        current.prompt_open = true;
        if (!enrolled) leadInput.markLegacyPromptObserved(current);
        await this.persistSessions();
      }
      const pub = await publish(forwarded);
      if (relayTerminal) pub.relayTerminal = true;
      if (cursorCommitted) pub.cursorCommitted = true;
      return pub;
    };
    const withHook = observation => this.withHookLock(session, () => runHook(observation));
    let outcome = lockHeld ? await runHook() : await withHook();
    if (outcome.initializeStage) {
      // The validated hook has bound its provider and saved the candidate.
      // Read the bound receipt without holding either terminal mutation lock.
      const observation = await leadInput.observeInitializeReceipt(outcome.initializeStage);
      outcome = await this.withSessionLock(session, () => withHook(observation));
    }
    if (outcome.relayTerminal) this.leadTerminal.scheduleRelay(session);
    if (outcome.drainEvents && !lockHeld) {
      if (outcome.waitDrain) await this.drainSpool('events');
      else this.drainSpool('events').catch(error => this.log(error));
    } else if (outcome.drainEvents && lockHeld) {
      setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    } else if (outcome.emit && !lockHeld) {
      await this.emitEvent(outcome.emit);
    } else if (outcome.emit && lockHeld) {
      await this.spool('events', outcome.emit);
      setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    }
    if (outcome.drainEvents || outcome.emit) return { ok: true, ...(outcome.deferred ? { deferred: true } : {}), ...(outcome.cursorCommitted ? { cursorCommitted: true } : {}) };
    return outcome;
  }
  comparisonCleanup() {
    const cleanup = require('./lib/comparison-cleanup').createComparisonCleanup(this, command);
    return { ...cleanup, reconcile: async () => {
      for (const session of Object.values(this.sessions)) {
        if (session.role === 'verifier' && session.created_worktree && !session.worktree_removed && session.comparison_source_exit_ms && !await this.comparisonSourceHeld(session)) return this.sweepTmp();
      }
    } };
  }
  async deferComparisonWorkerCleanup(caller, worker, branch) {
    const journal = this.comparison?.journal;
    if (worker.comparison_build?.mode !== 'comparison') return false;
    if (!journal) throw Object.assign(new Error('comparison cleanup unavailable'), { status: 503 });
    const cleanup = require('./lib/comparison-cleanup');
    const reports = (await journal.status()).reports;
    const report = cleanup.acceptedReport(worker, caller, reports);
    if (!report) {
      for (const candidate of reports.filter(r => r.kind === 'worker' && r.scope?.thread_id === worker.thread_id && r.scope.local_run_id === worker.comparison_build.run_id && r.scope.reporter === worker.name && r.scope.attempt === worker.attempt_id)) {
        if (await journal.holdsAttempt(candidate.scope)) die('comparison cleanup identity unavailable');
      }
      return false;
    }
    if (!await journal.holdsAttempt(report.scope)) return false;
    const targets = cleanup.targetsFor(worker, caller, branch);
    if (!targets.length || worker.status !== 'stopped') die('worker is still running');
    const job = { id: cleanup.jobId(worker), scope: report.scope, targets };
    const adapter = this.comparisonCleanup();
    for (const target of targets) {
      const checked = await adapter.check(job, target);
      if (checked.state !== 'ready') die('worker has no removable worktree');
    }
    await journal.deferCleanup(job);
    return true;
  }
  // Spec "Branches and checkouts": a sub-lead removes a worker's worktree once that worker is done and merged.
  async removeWorkerWorktree(caller, workerName, cwd) {
    if (caller.role !== 'sub-lead') die('only a sub-lead may remove a worker worktree');
    const worker = this.sessions[workerName];
    if (!worker || worker.role !== 'worker' || worker.thread_id !== caller.thread_id) die('args[0] must name a worker session of this thread');
    if (!worker.created_worktree || worker.worktree_removed) die('worker has no removable worktree');
    if (worker.transport === 'native') {
      if (!this.nativeOwners.confirmedWorkerExit(worker)) die('native worker exit unconfirmed');
    } else if (worker.status !== 'stopped') {
      const live = this.liveTmux();
      if (!live) die('tmux could not be checked; try again');
      if (live.has(worker.name)) die('worker is still running');
    }
    if (caller.repos || worker.repos) {
      if (!caller.repos || !worker.repos) die('incompatible worker workspace');
      for (const [alias, member] of Object.entries(worker.repos)) {
        if (member.worktree_removed) continue;
        if (!caller.repos[alias]) die('unknown worker repository');
        if (!command('git', ['-C', caller.repos[alias].worktree, 'merge-base', '--is-ancestor', member.branch, 'HEAD']).ok) die('worker branch is not fully merged into yours');
      }
      if (await this.deferComparisonWorkerCleanup(caller, worker)) return { ok: true, status: 0, stdout: '', stderr: '', deferred: true };
      for (const member of Object.values(worker.repos)) {
        if (member.worktree_removed) continue;
        const result = command('git', ['-C', member.path, 'worktree', 'remove', member.worktree]);
        if (!result.ok) return { ok: false, status: result.status, stdout: result.stdout, stderr: result.stderr };
        member.worktree_removed = true;
        await this.persistSessions();
      }
      await fsp.rmdir(worker.worktree).catch(() => {});
      worker.worktree_removed = true; await this.persistSessions();
      return { ok: true, status: 0, stdout: '', stderr: '' };
    }
    const branch = command('git', ['-C', worker.worktree, 'rev-parse', '--abbrev-ref', 'HEAD']);
    if (!branch.ok || !branch.stdout.trim() || branch.stdout.trim() === 'HEAD') die('worker branch cannot be determined');
    if (!command('git', ['merge-base', '--is-ancestor', branch.stdout.trim(), 'HEAD'], { cwd }).ok) die('worker branch is not fully merged into yours');
    if (await this.deferComparisonWorkerCleanup(caller, worker, branch.stdout.trim())) return { ok: true, status: 0, stdout: '', stderr: '', deferred: true };
    const retirement = await this.win.retire(worker, { kind: 'merge', destroy: async () => {
      const result = command('git', ['worktree', 'remove', path.resolve(worker.worktree)], { cwd });
      return { gone: result.ok, reason: result.stderr.trim() || 'git worktree remove failed', result };
    } });
    if (retirement.kept) die(retirement.reason);
    const result = retirement.value.result;
    if (result.ok) { worker.worktree_removed = true; await this.persistSessions(); }
    return { ok: result.ok, status: result.status, stdout: result.stdout, stderr: result.stderr };
  }
  // Any admitted git write or document commit of this thread that has not returned yet.
  gitBusy(threadId) { return this.threadGitOperations.has(threadId); }
  async git(session, input) {
    await this.withThreadLock(session.thread_id, () => {
      if (!['read-document', 'read-worker-report', 'authorize-coordinator-shell'].includes(input.operation) && require('./lib/thread-round').pending(this, session.thread_id)) throw Object.assign(new Error('a new round is starting'), { status: 409 });
      if (['push', 'pr'].includes(input.operation) && require('./lib/base-switch').pending(this, session.thread_id)) throw Object.assign(new Error('a base switch is pending'), { status: 409 });
      this.threadGitOperations.set(session.thread_id, (this.threadGitOperations.get(session.thread_id) || 0) + 1);
    });
    try { return await this.gitOperation(session, input); }
    finally {
      const count = this.threadGitOperations.get(session.thread_id) - 1;
      if (count) this.threadGitOperations.set(session.thread_id, count);
      else this.threadGitOperations.delete(session.thread_id);
    }
  }
  async gitOperation(session, input) {
    const operation = input.operation; const args = Array.isArray(input.args) ? input.args.map(String) : [];
    if (operation === 'authorize-coordinator-shell') return require('./lib/native/shell').authorize(this, session);
    if (session.role === 'researcher') throw Object.assign(new Error('researchers cannot run git write operations'), { status: 403 });
    if (operation === 'worker-edit') return this.withThreadLock(session.thread_id, () =>
      require('./lib/native/edit').edit(this, session, input, commandAsync, gitIdentityArgs));
    if (operation === 'commit-document' || operation === 'read-document')
      return this.withThreadLock(session.thread_id, () => {
        if (operation === 'commit-document' && require('./lib/thread-round').pending(this, session.thread_id))
          throw Object.assign(new Error('a new round is starting'), { status: 409 });
        return require('./lib/native/documents').document(this, session, input, commandAsync, gitIdentityArgs);
      });
    if (['read-worker-report', 'merge-worker', 'cleanup-worker'].includes(operation))
      return this.withThreadLock(session.thread_id, () => require('./lib/native/integration').integrate(
        this, session, input, commandAsync, gitIdentityArgs));
    const allowed = new Set(['fetch', 'commit', 'merge', 'cherry-pick', 'revert', 'push', 'pr', 'worktree-remove']);
    if (!allowed.has(operation)) die('unsupported git operation');
    if (operation === 'commit' && (!Array.isArray(input.paths) || input.paths.length === 0)) throw Object.assign(new Error('commit requires explicit paths'), { status: 400 });
    if (operation === 'commit' && !String(input.message || '').trim()) throw Object.assign(new Error('commit requires a message'), { status: 400 });
    if (!session.repos && input.repo !== undefined) die('--repo is only used in multi-repo threads');
    if (session.repos && operation !== 'worktree-remove' && !input.repo) die('multi-repo thread requires --repo <alias>');
    if (session.repos && operation === 'worktree-remove' && input.repo !== undefined) die('worktree-remove takes no --repo');
    if (session.repos && operation !== 'worktree-remove' && !Object.hasOwn(session.repos, input.repo)) die('unknown repository alias');
    const cwd = path.resolve(session.repos && operation !== 'worktree-remove' ? session.repos[input.repo].worktree : session.worktree);
    if (operation === 'worktree-remove') return this.removeWorkerWorktree(session, args[0], cwd);
    if (operation === 'commit' && input.paths.some(item => {
      const candidate = path.resolve(cwd, String(item));
      return candidate !== cwd && !candidate.startsWith(`${cwd}${path.sep}`);
    })) throw Object.assign(new Error('path is outside the calling session worktree'), { status: 403 });
    const run = (program, argv, env) => command(program, argv, { cwd, ...(env ? { env: { ...process.env, ...env } } : {}) });
    let result;
    // The member a base switch's journal keys its state by.
    const member = session.repos ? input.repo : 'primary';
    // How git runs this operation while files are protected: the settings that change it are off.
    const protection = what => require('./lib/base-switch').bringOptions(this, session.thread_id, member, cwd, commandAsync, what);
    let note = '';
    if (operation === 'commit') {
      result = await require('./lib/base-switch').stage(this, session.thread_id, { key: member, cwd }, input.paths, { command });
      note = result.note || '';
    }
    if (operation === 'commit' && result.ok) {
      const merging = run('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).ok;
      const options = await protection('commit');
      result = run('git', [...options.prefix, ...gitIdentityArgs(cwd), 'commit', '-m', input.message, ...(merging || result.whole ? [] : ['--', ...input.paths])], options.env);
    }
    const base = session.repos ? session.repos[input.repo]?.default_branch : session.default_branch;
    const failedBase = async (output) => {
      const common = await commandAsync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
      if (!common.ok) die(common.stderr.trim() || 'repository cannot be determined');
      const problem = await this.inRepoQueue(path.dirname(common.stdout.trim()), () => this.baseProblem(cwd, base, session.repos ? input.repo : undefined));
      return problem && { ok: false, status: 1, stdout: output?.stdout || '', stderr: `${output?.stderr || ''}${problem.message}\n` };
    };
    if (operation === 'fetch') {
      result = run('git', ['fetch', ...args]);
      if (!args.length && base && result.ok) result = await failedBase(result) || result;
    }
    // Bringing in a file ignored before the thread moved is refused before anything happens, and git runs
    // with what was checked.
    const brought = ['merge', 'cherry-pick', 'revert'].includes(operation)
      ? await require('./lib/base-switch').bringing(this, session.thread_id, member, cwd, operation, args, commandAsync) : null;
    if (brought?.refusal) result = { ok: false, status: 1, stdout: '', stderr: `${brought.refusal}.\n` };
    else if (operation === 'merge') result = await this.win.withMergeCheck(session, cwd, args, () => run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'merge', ...brought.args], brought.env));
    else if (operation === 'cherry-pick') result = run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'cherry-pick', ...brought.args], brought.env);
    else if (operation === 'revert') result = run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'revert', ...brought.args], brought.env);
    if (operation === 'push' || operation === 'pr') {
      // A pull request can publish the branch too, so it gets the push's check, on HEAD.
      const { refusal, args: sent } = await require('./lib/base-switch').pushRefusal(this, session.thread_id, member, cwd, operation === 'push' ? args : null, commandAsync);
      if (refusal) result = { ok: false, status: 1, stdout: '', stderr: `${refusal}.\n` };
      else if (operation === 'push') {
        const options = await protection('push');
        result = run('git', [...options.prefix, 'push', ...sent], options.env);
      }
      else {
        const argv = base ? prBaseArgs(args, base) : args;
        result = (base && await failedBase()) || run('gh', ['pr', 'create', ...argv]);
      }
    }
    if (result.ok && operation === 'commit' && session.role === 'sub-lead'
        && cwd === path.resolve(session.primary_worktree || session.worktree)) {
      await this.publishCommittedProgress(session, cwd, input.paths, result);
    }
    if (note) result[result.ok ? 'stdout' : 'stderr'] += note;
    return { ok: result.ok, status: result.status, stdout: result.stdout, stderr: result.stderr };
  }
  async publishCommittedProgress(session, cwd, files, result) {
    const paths = files.map(item => path.relative(cwd, path.resolve(cwd, String(item))).split(path.sep).join('/'));
    const plans = [...new Set(paths.filter(file => /^docs\/plans\/[^/]+\/PLAN\.md$/.test(file)))];
    if (plans.length === 1) {
      const plan = await commandAsync('git', ['show', `HEAD:${plans[0]}`], { cwd });
      const progress = plan.ok && buildProgress(plan.stdout);
      if (progress === null) result.stderr += '\nBuild progress needs a valid Implementation Tasks table in PLAN.md.\n';
      if (progress) {
        try {
          await this.spool('cards', { kind: 'progress', stage: 'build', ...progress, machines: [],
            choice_waiting: false, session: session.name, thread_id: session.thread_id });
          this.drainSpool('cards').catch(error => this.log(error));
        } catch (error) {
          // The commit already succeeded. Surface a delivery failure without inviting a retry of the commit.
          result.stderr += `\nCould not queue build progress: ${error.message}\n`;
        }
      }
    }
  }
  launchDiagnostic(hop, action, attempt, started, outcome, force = false) {
    const elapsed = Date.now() - started;
    if (!force && elapsed < 1000) return;
    const safeAttempt = typeof attempt === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(attempt) ? attempt : '-';
    this.log(`launch hop=${hop} action=${action} attempt=${safeAttempt} elapsed_ms=${elapsed} outcome=${outcome}`);
  }
  async forwardSession(agent, input, { deadline, signal, route = 'session' } = {}) {
    if (!this.config.hub_url) throw Object.assign(new Error('hub unavailable'), { status: 503 });
    const launch = input?.action === 'start';
    const started = Date.now();
    const until = launch ? Math.min(started + this.retryWindow, Number.isSafeInteger(deadline) ? deadline : Infinity) : started + this.retryWindow;
    const headers = { [HUB_HEADER]: await this.secret(), ...(launch ? { 'x-wheelchair-launch-deadline': String(until) } : {}) };
    if (launch && agent.transport === 'native') {
      if (!agent.session_instance || !this.nativeOwners.matches(this.nativeOwners.owners.get(agent.name), agent)) {
        throw Object.assign(new Error('unverified native caller'), { status: 403 });
      }
      headers['x-wheelchair-native-caller'] = agent.session_instance;
    }
    let diagnostics = 0;
    const problem = (time, outcome) => { if (diagnostics++ < 8) this.launchDiagnostic('machine-forward', 'start', input.attempt_id, time, outcome, true); };
    while (true) {
      const attemptStarted = Date.now();
      if (launch && (signal?.aborted || attemptStarted >= until)) {
        this.launchDiagnostic('machine-forward', 'start', input.attempt_id, started, signal?.aborted ? 'disconnected' : 'deadline', true);
        throw Object.assign(new Error('hub unavailable'), { status: 503 });
      }
      const attemptTimeout = launch ? Math.min(5000, until - attemptStarted) : 5000;
      try {
        const response = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${route}`, 'POST', headers, { ...input, calling_session: agent.name }, attemptTimeout, false, launch, launch ? signal : undefined);
        if (response.status >= 200 && response.status < 300) {
          if (launch) this.launchDiagnostic('machine-forward', 'start', input.attempt_id, attemptStarted, 'success');
          return JSON.parse(response.body || '{}');
        }
        if (response.status < 502 || response.status > 504) {
          if (launch) this.launchDiagnostic('machine-forward', 'start', input.attempt_id, attemptStarted, 'terminal-refusal', true);
          let reason = 'hub refused the request';
          try { const body = JSON.parse(response.body || '{}'); reason = (typeof body.detail === 'string' && body.detail ? body.detail : body.error) || reason; } catch { /* keep the generic reason */ }
          throw Object.assign(new Error(reason), { status: response.status, refused: true });
        }
        if (launch) problem(attemptStarted, 'retryable-response');
      } catch (error) {
        if (error.refused) throw error;
        if (launch) problem(attemptStarted, signal?.aborted ? 'disconnected' : error.message === 'response timeout' ? 'dribble-timeout' : error.message === 'timeout' ? 'timeout' : 'transport-failure');
      }
      if (Date.now() >= until || (launch && signal?.aborted)) throw Object.assign(new Error('hub unavailable'), { status: 503 });
      if (launch) {
        await new Promise(resolve => {
          const timer = setTimeout(done, Math.min(this.retryDelay, Math.max(0, until - Date.now())));
          function done() { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); }
          signal?.addEventListener('abort', done, { once: true });
          if (signal?.aborted) done();
        });
      } else await new Promise(resolve => setTimeout(resolve, this.retryDelay));
    }
  }
  loginRecord(account) {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(account)) die('invalid account');
    let record = this.logins[account];
    const splitLogin = connectors.list().find(manifest => adapters[manifest.cli]?.splitQuotas && account === defaultAccount(manifest.cli));
    if (!record && (this.liveTmux()?.has(`wc-login-${account}`) || (splitLogin && this.signInGeneration.data.attempt))) {
      const defaultEntry = Object.entries(adapters).find(([cli]) => account === defaultAccount(cli));
      if (defaultEntry) record = { cli: defaultEntry[0], dir: null };
      else {
        const dir = accountDir(`~/.wheelchair/accounts/${account}`, account);
        try { const meta = JSON.parse(fs.readFileSync(path.join(dir, 'wheelchair-account.json'), 'utf8')); if (meta.id === account && adapters[meta.cli]) record = { cli: meta.cli, dir }; } catch {}
      }
      if (record) this.logins[account] = record;
    }
    if (!record) throw Object.assign(new Error('login not found'), { status: 404 });
    return record;
  }
  async startLogin(input) {
    const { account, cli } = input, adapter = adapters[cli];
    if (typeof account !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(account) || !adapter) die('invalid account or cli');
    const dir = accountDir(input.dir, account);
    if ((!dir && account !== defaultAccount(cli)) || (dir && Object.keys(adapters).some(cli => account === defaultAccount(cli)))) die('invalid default account');
    if (adapter.resolveCli && !adapter.resolveCli()) { const manifest = connectors.manifest(cli); throw Object.assign(new Error(`${manifest.shortName || manifest.displayName} is not installed`), { status: 409 }); }
    if (dir) adapter.seed(dir, account);
    await adapter.prepare?.(dir);
    const name = `wc-login-${account}`;
    const killTarget = connectors.manifest(cli).login?.killTarget;
    this.tmux(['kill-session', '-t', killTarget === 'pane' ? `=${name}:` : killTarget === 'session' ? `=${name}` : name]);
    const cmd = ['env', `PATH=${process.env.PATH || ''}`, ...Object.entries(adapter.loginEnv(dir)).map(([k, v]) => `${k}=${v}`), ...adapter.loginCommand(dir)].map(shellQuote).join(' ');
    const script = `${cmd}; printf '\n__wc_login_exit %s\n' "$?"; sleep 600`;
    const cwd = adapter.loginCwd?.(this.stateDir);
    const result = this.tmux(['new-session', '-d', '-s', name, '-x', '200', '-y', '50', ...(cwd ? ['-c', cwd] : []), ['sh', '-c', script].map(shellQuote).join(' ')]);
    if (!result.ok) die(result.stderr.trim() || 'login session failed to start');
    this.logins[account] = { cli, dir };
    if (adapters[cli]?.splitQuotas) this.signInGeneration.start();
    return { state: 'starting' };
  }
  loginPane(account) {
    const record = this.loginRecord(account);
    const result = this.tmux(['capture-pane', '-p', '-e', ...(connectors.manifest(record.cli)?.joinPaneLines ? ['-J'] : []), '-t', `=wc-login-${account}:`]);
    if (!result.ok) throw Object.assign(new Error('login pane unavailable'), { status: 409 });
    const pane = scrubOutput(result.stdout);
    if (adapters[record.cli]?.splitQuotas && adapters[record.cli].parseLogin(pane)) this.signInGeneration.challenge();
    return pane;
  }
  loginState(account) {
    const record = this.loginRecord(account), adapter = adapters[record.cli];
    if (adapter.loginResult?.(record)) return adapter.loginResult(record);
    const captured = this.tmux(['capture-pane', '-p', ...(connectors.manifest(record.cli)?.joinPaneLines ? ['-J'] : []), '-t', `=wc-login-${account}:`]);
    const pane = captured.ok ? scrubOutput(captured.stdout) : '';
    const specialized = adapter.loginState?.(record, pane, captured.ok, { liveTmux: () => this.liveTmux(), kill: () => this.tmux(['kill-session', '-t', `=wc-login-${account}:`]), account });
    if (specialized) return specialized;
    if (!captured.ok || /__wc_login_exit \d+/.test(pane)) {
      const observation = adapter.loginStatus(record.dir);
      const logged_in = observation.logged_in;
      if (adapters[record.cli]?.splitQuotas) this.signInGeneration.observe(observation.login_observation, true);
      return { state: logged_in ? 'done' : 'failed', url: null, code: null, wantsCode: false, logged_in };
    }
    if (adapter.loginDone?.(pane)) {
      this.tmux(['kill-session', '-t', `wc-login-${account}`]);
      const observation = adapter.loginStatus(record.dir);
      const logged_in = observation.logged_in;
      if (adapters[record.cli]?.splitQuotas) this.signInGeneration.observe(observation.login_observation, true);
      return { state: logged_in ? 'done' : 'failed', url: null, code: null, wantsCode: false, logged_in };
    }
    const prompt = adapter.loginPrompt?.(pane);
    if (prompt) {
      const { step, keys } = Array.isArray(prompt) ? { step: 'default', keys: prompt } : prompt;
      record.answered_steps ||= new Set();
      if (!record.answered_steps.has(step)) { for (const key of keys) this.tmux(['send-keys', '-t', `wc-login-${account}`, key]); record.answered_steps.add(step); }
    }
    const parsed = adapter.parseLogin(pane);
    if (parsed && adapters[record.cli]?.splitQuotas) this.signInGeneration.challenge();
    return { state: parsed ? 'waiting' : 'starting', url: parsed?.url || null, code: parsed?.code || null, wantsCode: parsed?.wantsCode || false, logged_in: false };
  }
  // The session list alone: tmux only, no CLI checks. /v1/sessions is polled every few
  // seconds, and the login checks status() runs are synchronous and take over a second.
  sessionList() {
    const live = this.liveTmux();
    const others = [...(live || [])].filter(name => !name.startsWith('wc-login-') && !this.sessions[name]).map(name => ({ name, managed: false, running: true }));
    return [...Object.values(this.sessions).filter(s => !s.name.startsWith('wc-login-')
      && (!s.comparison_launch || s.comparison_launch === 'started')).map(s => {
        const { project_tools, ...visible } = s;
        return { ...publicSession(visible), codex_thread_id: s.codex_thread_id || null, managed: true,
          ...(s.transport === 'native' ? this.nativeOwners.running(s) : { ...(this.activity?.evidence(s) || {}), ...(live ? { running: live.has(s.name) } : {}) }) };
      }), ...others];
  }
  async observeSplitStatus(adapter, dir) {
    const before = JSON.stringify(this.signInGeneration.data);
    const login = await adapter.loginStatus(dir, asyncStatus);
    if (before !== JSON.stringify(this.signInGeneration.data)) {
      throw Object.assign(new Error('sign-in changed during probe'), { status: 409 });
    }
    this.signInGeneration.observe(login.login_observation);
    return login;
  }
  async pollStatus() {
    // Coalesce overlapping polls only. Never reuse a completed observation
    // or apply one across a change in the sign-in generation or challenge.
    const key = JSON.stringify(this.signInGeneration.data);
    if (this.statusPoll?.key === key) return this.statusPoll.result;
    const result = this.readStatus(key);
    this.statusPoll = { key, result };
    try { return await result; }
    finally { if (this.statusPoll?.result === result) delete this.statusPoll; }
  }
  async readStatus(key) {
    const inventory = this.statusInventory();
    const defaults = {};
    const named = [];
    const probes = inventory.entries.slice();
    const readNamed = async () => {
      while (probes.length) {
        const { id, cli, dir } = probes.shift();
        try { named.push({ id, cli, ...await adapters[cli].loginStatus(dir, asyncStatus) }); }
        catch { /* skip unreadable accounts as in status() */ }
      }
    };
    await Promise.all([
      ...Object.entries(adapters).map(async ([cli, adapter]) => { defaults[cli] = await adapter.loginStatus(null, asyncStatus); }),
      readNamed(), readNamed(),
    ]);
    const statuses = Object.fromEntries(await Promise.all(connectors.list().map(async ({ cli, capabilities }) => {
      if (capabilities.versionCheck) return [cli, this.cliStatus(cli, defaults[cli])];
      const version = await commandAsync('sh', ['-c', `command -v ${cli}`], { timeout: 3000 });
      const check = version.ok && await commandAsync(cli, ['--version'], { timeout: 5000 });
      return [cli, this.cliStatus(cli, defaults[cli], version, check)];
    })));
    if (JSON.stringify(this.signInGeneration.data) !== key || !isDeepStrictEqual(inventory, this.statusInventory())) {
      throw Object.assign(new Error('status changed during probe'), { status: 503 });
    }
    const order = new Map(inventory.entries.map(({ id }, index) => [id, index]));
    named.sort((a, b) => order.get(a.id) - order.get(b.id));
    return this.status(defaults, inventory, named, statuses);
  }
  statusInventory() {
    const root = path.join(os.homedir(), '.wheelchair', 'accounts');
    let folders = [];
    let inventoryComplete = false;
    const slots = [];
    try {
      folders = fs.readdirSync(root, { withFileTypes: true });
      inventoryComplete = true;
      for (const entry of folders) {
        if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(entry.name)) slots.push(entry.name);
      }
      slots.sort();
    } catch (error) {
      if (error?.code === 'ENOENT') inventoryComplete = true;
    }
    const entries = [];
    for (const folder of folders.filter(e => e.isDirectory())) {
      try {
        const dir = path.join(root, folder.name);
        const { id, cli } = JSON.parse(fs.readFileSync(path.join(dir, 'wheelchair-account.json'), 'utf8'));
        if (id === folder.name && adapters[cli] && /^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) entries.push({ id, cli, dir });
      } catch { /* not a configured account */ }
    }
    return { entries, inventoryComplete, slots };
  }
  status(defaults, inventory = this.statusInventory(), named, statuses) {
    defaults ||= Object.fromEntries(Object.entries(adapters).map(([cli, adapter]) => [cli, adapter.loginStatus(null)]));
    const splitProvider = connectors.list().find(manifest => adapters[manifest.cli]?.splitQuotas);
    if (splitProvider) this.signInGeneration.observe(defaults[splitProvider.cli]?.login_observation);
    statuses ||= Object.fromEntries(connectors.list().map(m => [m.cli, this.cliStatus(m.cli, defaults[m.cli])]));
    statuses = Object.fromEntries(Object.entries(statuses).map(([cli, status]) => [cli, this.managedStatus(cli, status)]));
    const accounts = Object.keys(adapters).map(cli => ({ id: defaultAccount(cli), cli, ...defaults[cli] }));
    const { entries, inventoryComplete, slots } = inventory;
    if (named) accounts.push(...named);
    else for (const { id, cli, dir } of entries) {
      try { accounts.push({ id, cli, ...adapters[cli].loginStatus(dir) }); } catch { /* unreadable account */ }
    }
    for (const entry of accounts) delete entry.authenticated;
    for (const entry of accounts) if (statuses[entry.cli].problem && connectors.manifest(entry.cli)?.capabilities.versionCheck) { entry.logged_in = false; delete entry.problem; }
    return { version: this.version, ...require('./lib/native/selection').discovery(this), comparison_launch: 1, thread_rounds: 1, split_quotas: 1, sign_in_generation: this.signInGeneration.generation, live_restart: 1, archive_confirmed_protocol: 1, lead_input_protocol: 1, lead_succession: 1, follow_update_protocol: 2, ...statuses, recipes: Object.fromEntries(providers.map(p => [p, !!loadRecipes()[p]])), accounts, account_inventory: { complete: inventoryComplete, slots }, sessions: this.sessionList() };
  }
  async checkStartupExit(session) {
    if (session.comparison_launch && session.comparison_launch !== 'started') return;
    const reason = adapters[session.cli]?.startupCheck?.(session);
    if (!reason) return;
    session.end_reason = reason;
    await this.persistSessions();
  }
  async reconcilePiExits() {
    const live = this.liveTmux();
    if (live) for (const session of Object.values(this.sessions)) if (!live.has(session.name)) await this.checkStartupExit(session);
  }
  launchPath(cli) { return adapters[cli].launchPath(this); }
  checkVersion(cli, executable) { return adapters[cli].checkVersion(this, executable); }
  async versionGate(cli) {
    if (!connectors.manifest(cli).capabilities.versionCheck) return;
    await this.checkVersion(cli);
    const status = this.cliStatus(cli), manifest = connectors.manifest(cli);
    if (!status.installed) die(`${manifest.shortName || manifest.displayName} is not installed`);
    if (status.problem) die(status.problem);
    return status;
  }
  managedStatus(cli, status) {
    const manifest = connectors.manifest(cli);
    let managed = false;
    if (status.installed && (manifest.install.managedPrefix || manifest.install.selfUpdate)) {
      const found = command('sh', ['-c', `command -v ${manifest.install.binary}`], {}, true);
      const candidate = found.ok ? found.stdout.trim() : manifest.install.lookup === 'fallback' ? homePath(manifest.install.fallbackPath) : null;
      managed = installSource(manifest.install, candidate) !== null;
    }
    return { ...status, managed };
  }
  cliStatus(cli, login = adapters[cli].loginStatus(null), version, check) {
    if (connectors.manifest(cli).capabilities.versionCheck) return adapters[cli].versionStatus(this, login);
    version ||= command('sh', ['-c', `command -v ${cli}`], {}, true);
    if (!version.ok) {
      const missing = (version.status === 1 || version.status === 127) && !version.error && !version.signal;
      return { installed: false, logged_in: false, ...(missing ? { tool_observation: 'missing' } : {}) };
    }
    check ||= command(cli, ['--version'], {}, true);
    const out = check.stdout.trim() || check.stderr.trim();
    const tool_observation = check.ok && !check.error && !check.signal ? adapters[cli].versionObservation?.(check) : undefined;
    return { installed: true, logged_in: login.logged_in, version: out, ...(tool_observation ? { tool_observation } : {}) };
  }
  // Runs claude -p for the hub's style preview. Asynchronous on purpose: up to a minute of
  // waiting must not block the service's event loop. Never answers with a throw: the
  // status and body come back together.
  preview(input) {
    const model = input.model; const prompt = input.prompt;
    if (typeof model !== 'string' || !/^[A-Za-z0-9._:\[\]-]+$/.test(model)) die('model is required');
    if (typeof prompt !== 'string' || !prompt.trim()) die('prompt is required');
    const previewTool = connectors.list().find(m => m.stylePreview);
    const previewCli = previewTool.cli;
    return new Promise(resolve => {
      let child; let out = ''; let err = ''; let done = false;
      const finish = (status, body) => { if (done) return; done = true; clearTimeout(timer); resolve({ status, body }); };
      const timer = setTimeout(() => { finish(504, { error: 'preview timed out after 60 s' }); if (child) child.kill('SIGKILL'); }, this.previewTimeoutMs);
      try { child = spawn(previewCli, adapters[previewCli].stylePreviewArgv(model), { env: { ...process.env, WHEELCHAIR_LANE: '1' }, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch (error) { return finish(503, { error: `${previewCli} is not installed` }); }
      child.on('error', error => finish(error.code === 'ENOENT' ? 503 : 502, { error: error.code === 'ENOENT' ? `${previewCli} is not installed` : error.message }));
      child.stdout.on('data', chunk => { out += chunk; });
      child.stderr.on('data', chunk => { err += chunk; });
      child.stdin.on('error', () => {});
      child.on('close', code => {
        if (code === 0) return finish(200, { text: out.trim() });
        const last = err.split('\n').map(l => l.trim()).filter(Boolean).pop();
        finish(502, { error: last || `${previewCli} exited ${code}` });
      });
      child.stdin.end(prompt);
    });
  }
  // GET /v1/projects: reads only. `folder` scans three levels; `check` vets one path.
  async projects(params) {
    const folder = params.get('folder'); const check = params.get('check');
    if (folder === null && check === null) die('folder or check is required');
    const expand = value => {
      const raw = value === '~' ? os.homedir() : value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value;
      return raw.length > 1 ? raw.replace(/\/+$/, '') || '/' : raw;
    };
    const nameOk = name => /^[A-Za-z0-9._-]+$/.test(name) && !name.includes('..');
    const kind = async target => { try { return (await fsp.stat(target)).isDirectory() ? 'dir' : 'file'; } catch { return null; } };
    const hasGit = target => fsp.lstat(path.join(target, '.git')).then(() => true, () => false);
    const out = {};
    if (folder !== null) {
      const dir = expand(folder);
      if (!path.isAbsolute(dir)) die('folder must be an absolute path');
      const found = []; let error;
      const type = await kind(dir);
      if (!type) error = 'does not exist'; else if (type !== 'dir') error = 'is not a directory';
      else {
        try { found.push(...await projectSetup.scanProjects(dir, 3)); }
        catch (e) { error = e.code === 'EACCES' ? 'cannot be read' : 'does not exist'; }
      }
      out.found = found; if (error) out.folder_error = error;
    }
    if (check !== null) {
      const target = expand(check);
      if (!path.isAbsolute(target)) out.checked = { path: target, ok: false, reason: 'must be an absolute path' };
      else {
        const type = await kind(target); let reason;
        if (!type) reason = 'does not exist'; else if (type !== 'dir') reason = 'is not a directory';
        else if (!nameOk(path.basename(target))) reason = "has characters a thread can't use in its name";
        else if (!await hasGit(target)) reason = 'is not a git repository';
        out.checked = reason ? { path: target, ok: false, reason } : { path: target, ok: true };
      }
    }
    return out;
  }
  // No earlier push of this thread can still land: none of this run's is open (the caller holds
  // the thread lock) and each one a previous run left in the ledger has no writer in the process table.
  async pushesDrained(threadId) {
    if (this.writers.activeCount(threadId, 'push') > 0) return { clear: false };
    const settled = await this.writers.settle(threadId, 'push', Object.values(this.sessions).filter(session => session.thread_id === threadId && session.worktree).map(session => session.worktree));
    return { clear: settled.clear };
  }
  async fetchHandoffBranch(repo, branch) {
    const ref = `refs/heads/${branch}`;
    const listed = await commandAsync('git', ['-C', repo, 'ls-remote', 'origin', ref]);
    if (!listed.ok) throw new Error(listed.stderr.trim() || 'git ls-remote failed');
    const line = listed.stdout.split('\n').map(row => row.split(/\s+/)).find(parts => parts[1] === ref);
    if (!line) return { remote_has_branch: false, remote_tip: null };
    const fetched = await commandAsync('git', ['-C', repo, 'fetch', 'origin', `+${ref}:refs/remotes/origin/${branch}`]);
    if (!fetched.ok) throw new Error(fetched.stderr.trim() || 'git fetch failed');
    const tip = await commandAsync('git', ['-C', repo, 'rev-parse', 'FETCH_HEAD']);
    if (!tip.ok) throw new Error(tip.stderr.trim() || 'git rev-parse failed');
    return { remote_has_branch: true, remote_tip: tip.stdout.trim() };
  }
  async handoff(input) {
    const invalid = message => { throw Object.assign(new Error(message), { status: 422, handoff: true }); };
    if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('invalid request');
    const { action, thread_id: id } = input;
    if (typeof id !== 'string' || !/^[0-9a-f]{12}$/.test(id)) invalid('invalid thread_id');
    const fields = {
      status: ['worktree'], push: ['worktree', 'branch', 'sha'],
      inspect: ['branch', 'head'], 'claim-commit': ['parent', 'message'],
      'claim-state': ['branch', 'parent', 'sha'], 'claim-push': ['branch', 'parent', 'sha'],
      'claim-revoke': ['branch', 'parent', 'sha'], reopen: [], 'reopen-check': [],
      'fast-forward': ['worktree', 'branch', 'head'], 'set-branch': ['branch', 'sha'],
      running: [], kill: ['names'], known: ['head'],
    };
    if (!Object.hasOwn(fields, action)) invalid('invalid action');
    for (const field of fields[action]) if (input[field] === undefined || input[field] === null) invalid(`${field} required`);
    if (input.branch !== undefined && !matches(input.branch, id)) invalid('invalid branch');
    for (const field of ['sha', 'parent', 'head', 'fallback_head']) if (input[field] !== undefined && (typeof input[field] !== 'string' || !/^[0-9a-f]{40}$/.test(input[field]))) invalid(`invalid ${field}`);
    if (input.slug !== undefined && (typeof input.slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(input.slug))) invalid('invalid slug');
    if (input.message !== undefined && (typeof input.message !== 'string' || !input.message.trim())) invalid('invalid message');
    if (input.pr_url !== undefined && (typeof input.pr_url !== 'string' || !/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/[0-9]+$/.test(input.pr_url))) invalid('invalid pr_url');
    if (action === 'kill' && (!Array.isArray(input.names) || input.names.some(name => typeof name !== 'string' || !name.startsWith(`wc-${id}-`)))) invalid('invalid names');
    const exportId = input.export_id;
    if (exportId !== undefined) {
      // A versioned export push names its attempt and the remote tip seen just before it.
      if (action !== 'push' || typeof exportId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(exportId)) invalid('invalid export_id');
      if (input.pre_push_remote_tip !== null && (typeof input.pre_push_remote_tip !== 'string' || !/^[0-9a-f]{40}$/.test(input.pre_push_remote_tip))) invalid('invalid pre_push_remote_tip');
    } else if (input.pre_push_remote_tip !== undefined) invalid('invalid pre_push_remote_tip');
    const reopenFields = ['archive_operation_id', 'archive_incarnation', 'next_incarnation'];
    const identity = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
    if (action === 'reopen' || action === 'reopen-check') {
      const given = reopenFields.filter(field => input[field] !== undefined);
      // The read-only preflight always names the exact fence and the incarnation it would open.
      if ((action === 'reopen-check' || given.length) && (given.length !== reopenFields.length || given.some(field => !identity(input[field])))) invalid('invalid archive reopen identity');
    } else if (['claim-commit', 'claim-push'].includes(action)) {
      // An explicit reimport or Undo claims while the old fence stands: all three fields, or none.
      if (reopenFields.some(field => input[field] !== undefined) && (reopenFields.some(field => !identity(input[field])))) invalid('invalid archive claim identity');
    } else if (['fast-forward', 'set-branch'].includes(action)) {
      // Archive-mode ref association names the exact existing fence it finishes work for.
      const given = ['archive_operation_id', 'archive_incarnation'].filter(field => input[field] !== undefined);
      if (given.length && (given.length !== 2 || given.some(field => !identity(input[field])) || input.next_incarnation !== undefined)) invalid('invalid archive identity');
    } else if (reopenFields.some(field => input[field] !== undefined)) invalid('invalid archive reopen identity');
    const gitAction = !['reopen', 'reopen-check', 'running', 'kill'].includes(action);
    // A confirmed Archive closes the handoff surface at admission: reads, stops and the exact
    // reopen stay open; the only mutation allowed is finishing ref association for the fence it
    // names. An action admitted before the fence keeps its place and still runs.
    const fence = this.archiveConfirmed.record(id);
    const readOnly = ['status', 'inspect', 'known', 'claim-state', 'running', 'kill', 'reopen', 'reopen-check'];
    const claiming = ['claim-commit', 'claim-push'].includes(action) && input.next_incarnation !== undefined;
    if (fence && !readOnly.includes(action)) {
      const exact = (['fast-forward', 'set-branch'].includes(action) || claiming) && input.archive_operation_id === fence.operation_id && input.archive_incarnation === fence.incarnation;
      if (!exact) return { result: 'failed', error: 'The thread is archived; this action is no longer accepted.' };
    } else if (!fence && input.archive_operation_id !== undefined && !['reopen', 'reopen-check'].includes(action)) {
      return { result: 'failed', error: 'No archive fence matches this request.' };
    }
    // Take the thread's place in line now, before any await, so an action admitted earlier
    // (a claim push, an export push) always finishes before a later one reads state.
    return this.withThreadLock(id, async () => {
      try {
        if (input.archive_operation_id !== undefined && ['fast-forward', 'set-branch', 'claim-commit', 'claim-push'].includes(action)) {
          // The fence the caller named must still be the one in force when this runs.
          const current = this.archiveConfirmed.record(id);
          if (!current || current.operation_id !== input.archive_operation_id || current.incarnation !== input.archive_incarnation) throw new Error('The archive fence this action was admitted under is no longer in force.');
          // A claim starts the reopened thread's Git work: reopen's own custody check must pass now, under this lock.
          if (input.next_incarnation !== undefined) this.archiveConfirmed.checkReopen(id, { operation_id: input.archive_operation_id, incarnation: input.archive_incarnation, next_incarnation: input.next_incarnation });
        }
        let repo;
        if (gitAction) {
          if (typeof input.project !== 'string' || !path.isAbsolute(input.project)) invalid('invalid project');
          const checked = await this.projects(new URLSearchParams({ check: input.project }));
          if (!checked.checked.ok) invalid('invalid project');
          repo = path.resolve(input.project);
        }
        if (input.worktree !== undefined) {
          if (typeof input.worktree !== 'string' || !path.isAbsolute(input.worktree)) invalid('invalid worktree');
          const target = path.resolve(input.worktree);
          const recorded = Object.values(this.sessions).some(s => s.thread_id === id && s.created_worktree && s.worktree && path.resolve(s.worktree) === target);
          const expected = repo && path.join(this.stateDir, 'worktrees', path.basename(repo), 'wc', id);
          if (!recorded && !(['inspect', 'known'].includes(action) && target === expected)) invalid('invalid worktree');
        }
        return await (gitAction ? this.inRepoQueue(repo, () => this.handoffAction(input, repo)) : this.handoffAction(input, repo));
      } catch (error) {
        if (error.handoff && error.status === 422) throw error;
        return { result: 'failed', error: error.message };
      }
    });
  }
  async handoffAction(input, repo) {
    const git = (...args) => commandAsync('git', ['-C', repo, ...args]);
    const run = async (...args) => {
      const result = await git(...args);
      if (!result.ok) throw new Error((result.stderr || result.stdout).trim().split('\n').pop() || 'git command failed');
      return result.stdout.trim();
    };
    const ancestor = async (a, b) => (await git('merge-base', '--is-ancestor', a, b)).ok;
    const repository = async () => normalizeGithubOrigin(await run('remote', 'get-url', 'origin'));
    const statuses = async (ref, slug) => {
      if (!slug) return { idea_status: null, plan_status: null, map_committed: false };
      const show = async name => git('show', `${ref}:docs/plans/${slug}/${name}.md`);
      const [idea, plan, map] = await Promise.all(['IDEA', 'PLAN', 'MAP'].map(show));
      const status = result => result.ok ? (result.stdout.match(/^status:\s*([^\s#]+)/m)?.[1] || null) : null;
      return { idea_status: status(idea), plan_status: status(plan), map_committed: map.ok };
    };
    const { action, head, worktree, slug } = input;
    const branch = input.branch === undefined ? idOnly(input.thread_id) : input.branch;
    // Every push is written to the writer ledger before it starts and is told apart from a
    // survivor of an earlier run by the child it recorded.
    const guardedPush = async (args, where) => {
      const owned = this.writers.admit('push', input.thread_id, { paths: [where, worktree, repo] });
      try {
        await owned.ready;
        return await commandAsync('git', ['-C', where, 'push', ...args], { onSpawn: child => this.writers.track(owned, child) });
      } finally { await owned.leave(); }
    };
    const claimState = async () => {
      let remote;
      try { remote = await this.fetchHandoffBranch(repo, branch); }
      catch (error) { return { result: 'unknown', error: error.message }; }
      const tip = remote.remote_tip;
      if (!remote.remote_has_branch) return { result: 'unknown' };
      if (tip === input.sha || await ancestor(input.sha, tip)) return { result: 'landed', remote_tip: tip };
      if (tip === input.parent) return { result: 'parent', remote_tip: tip };
      let picked_up_at = null;
      if (await ancestor(input.parent, tip)) {
        const commits = await run('rev-list', '--reverse', '--ancestry-path', `${input.parent}..${tip}`);
        if (commits) picked_up_at = await run('show', '-s', '--format=%cI', commits.split('\n')[0]);
      }
      return { result: 'moved', remote_tip: tip, picked_up_at };
    };
    if (action === 'claim-commit') return { sha: await run(...gitIdentityArgs(repo), 'commit-tree', `${input.parent}^{tree}`, '-p', input.parent, '-m', input.message) };
    // Actions on a thread run in admission order under the thread lock, so by the time this
    // reads the remote every earlier claim push has finished and cannot land afterwards.
    if (action === 'claim-state') {
      // Drained means no earlier push of this thread can land any more: the lock proves this
      // run's own, and the writer ledger proves any push a previous run left behind.
      const drained = await this.pushesDrained(input.thread_id);
      return { ...await claimState(), drained: drained.clear };
    }
    if (action === 'claim-push') {
      let state = await claimState(); let pushed;
      if (state.result === 'parent') {
        pushed = await guardedPush([`--force-with-lease=refs/heads/${branch}:${input.parent}`, 'origin', `${input.sha}:refs/heads/${branch}`], repo);
        state = await claimState();
      }
      if (state.result === 'parent' || state.result === 'unknown') {
        const error = pushed && !pushed.ok ? (pushed.stderr || pushed.stdout).trim().split('\n').pop() : state.error;
        return { result: 'unknown', ...(error ? { error } : {}) };
      }
      return state;
    }
    if (action === 'claim-revoke') {
      let state = await claimState();
      if (state.result === 'unknown' || state.remote_tip === input.parent) return { result: 'waiting' };
      if (state.remote_tip !== input.sha) return { result: 'gone' };
      const pushed = await guardedPush([`--force-with-lease=refs/heads/${branch}:${input.sha}`, 'origin', `${input.parent}:refs/heads/${branch}`], repo);
      if (pushed.ok) return { result: 'revoked' };
      state = await claimState();
      if (state.result === 'unknown' || state.remote_tip === input.parent) return { result: 'waiting' };
      if (state.remote_tip !== input.sha) return { result: 'gone' };
      return { result: 'failed', error: (pushed.stderr || pushed.stdout).trim().split('\n').pop() || 'git push failed' };
    }
    const setUpstream = async target => {
      await run('-C', target, 'config', `branch.${branch}.remote`, 'origin');
      await run('-C', target, 'config', `branch.${branch}.merge`, `refs/heads/${branch}`);
    };
    if (action === 'fast-forward') {
      if (await run('-C', worktree, 'status', '--porcelain')) return { result: 'failed', error: 'The worktree has uncommitted changes.' };
      const current = await git('-C', worktree, 'symbolic-ref', '--quiet', '--short', 'HEAD');
      if (!current.ok || current.stdout.trim() !== branch) return { result: 'failed', error: `The worktree is not on ${branch}.` };
      const old = await run('-C', worktree, 'rev-parse', 'HEAD');
      if (!await ancestor(old, head)) return { result: 'failed', error: 'The worktree has diverged.' };
      await run('-C', worktree, 'merge', '--ff-only', head);
      if (await run('-C', worktree, 'rev-parse', 'HEAD') !== head) return { result: 'failed', error: 'The worktree did not reach the requested head.' };
      await setUpstream(worktree);
      return { result: 'ok' };
    }
    if (action === 'set-branch') {
      const local = await git('rev-parse', '--verify', `refs/heads/${branch}`);
      if (local.ok && !await ancestor(local.stdout.trim(), input.sha)) return { result: 'failed', error: `a local branch ${branch} already exists and differs` };
      await run('branch', '-f', branch, input.sha);
      return { result: 'ok' };
    }
    if (action === 'known') {
      const name = branch;
      const local = await git('rev-parse', '--verify', `refs/heads/${name}`);
      const listed = await run('worktree', 'list', '--porcelain', '-z');
      const checked_out = []; let current = null;
      for (const line of listed.split('\0')) {
        if (line.startsWith('worktree ')) current = line.slice(9);
        else if (current !== null && line === `branch refs/heads/${name}`) checked_out.push(current);
      }
      const dirs = await fsp.readdir(path.join(this.stateDir, 'worktrees')).catch(() => []);
      let worktreeKnown = false;
      for (const project of dirs) {
        const projectDir = path.join(this.stateDir, 'worktrees', project);
        if (await fsp.stat(path.join(projectDir, 'wc', input.thread_id)).catch(() => null)) { worktreeKnown = true; break; }
        const names = await fsp.readdir(projectDir).catch(() => []);
        if (names.some(name => name.startsWith(`wc-${input.thread_id}-`))) { worktreeKnown = true; break; }
      }
      const known = worktreeKnown || Object.values(this.sessions).some(session => session.thread_id === input.thread_id) || this.archivedThreads.has(input.thread_id) || !!this.archivingThreads?.has(input.thread_id);
      return { known, local_branch: local.ok, local_ancestor: local.ok ? await ancestor(local.stdout.trim(), head) : null, checked_out };
    }
    if (action === 'reopen-check') {
      // Read-only preflight of the exact reopen: nothing is retired, and the reopen itself checks again.
      await this.archiveConfirmed.checkReopen(input.thread_id, { operation_id: input.archive_operation_id, incarnation: input.archive_incarnation, next_incarnation: input.next_incarnation });
      return { ok: true };
    }
    if (action === 'reopen') {
      if (input.archive_operation_id !== undefined) {
        // The exact confirmed fence retires only after sessions and cleanup have settled.
        const retired = await this.archiveConfirmed.retire(input.thread_id, { operation_id: input.archive_operation_id, incarnation: input.archive_incarnation, next_incarnation: input.next_incarnation });
        return { ok: true, fence_retired: true, ...(retired.replay ? { replay: true } : {}) };
      }
      if (this.archiveFenced(input.thread_id)) throw new Error('a confirmed archive fence needs its exact identity to reopen');
      this.archivingThreads.delete(input.thread_id);
      this.archivedThreads.delete(input.thread_id);
      await this.persistArchiveMarkers();
      return { ok: true };
    }
    if (action === 'running' || action === 'kill') {
      const prefix = `wc-${input.thread_id}-`;
      const running = () => {
        const live = this.liveTmux();
        if (!live) throw new Error('Could not list tmux sessions.');
        return [...new Set([...this.startingNames.keys(), ...live].filter(name => name.startsWith(prefix)))];
      };
      if (action === 'kill') {
        for (const name of input.names) {
          if (this.startingNames.has(name)) this.cancelledStarts.add(name);
          if (running().includes(name)) this.tmux(['kill-session', '-t', `=${name}`]);
          if (planning.isPlanning(this.sessions[name]) && !running().includes(name)) await this.stop(name);
        }
      }
      return { names: running() };
    }
    if (action === 'status') {
      const symbolic = await git('-C', worktree, 'symbolic-ref', '--quiet', '--short', 'HEAD');
      const current = symbolic.ok ? symbolic.stdout.trim() : null;
      const actualHead = await run('-C', worktree, 'rev-parse', 'HEAD');
      const dirty = !!(await run('-C', worktree, 'status', '--porcelain'));
      const remote = await this.fetchHandoffBranch(repo, branch);
      let pr_state = null; let pr_error;
      if (input.pr_url) {
        const gh = await commandAsync('gh', ['pr', 'view', '--json', 'state', '--', input.pr_url], { cwd: repo });
        if (gh.ok) { try { pr_state = JSON.parse(gh.stdout).state || null; } catch { pr_error = 'Invalid pull request response.'; } }
        else pr_error = gh.stderr.trim() || 'Could not check pull request.';
      }
      return { dirty, branch: current, head: actualHead, ...remote, ...await statuses(actualHead, slug), repository: await repository(), pr_state, ...(pr_error ? { pr_error } : {}) };
    }
    if (action === 'push' && input.export_id !== undefined) {
      // Versioned export push. The reply names what happened and whether every earlier push of
      // this thread is over: this handler held the thread lock, and the ledger answers for a
      // push a previous run of the machine left behind.
      const drained = await this.pushesDrained(input.thread_id);
      const reply = (result, remote_tip, extra = {}) => ({ export_id: input.export_id, drained: drained.clear, result, remote_tip, ...extra });
      // This publishes the thread's branch, so a base switch's last check applies. Handoff has one repository.
      const ignored = await require('./lib/base-switch').publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync, { branch });
      const pushed = ignored ? { ok: false } : await guardedPush(['origin', `${input.sha}:refs/heads/${branch}`], worktree);
      // What the child said. Only a child that ran to its own non-zero exit rejected the push;
      // a timeout, a signal or a child that never started says nothing about the remote.
      const refused = !pushed.ok && pushed.status !== null && pushed.status !== undefined && !pushed.timedOut && !pushed.signal && pushed.status !== 127;
      let remote = null;
      try { remote = await this.fetchHandoffBranch(repo, branch); } catch { remote = null; }
      // `remote` is null when the remote could not be read; otherwise a branch is either present
      // (a tip) or verified absent (null).
      const tip = remote ? (remote.remote_has_branch ? remote.remote_tip : null) : undefined;
      const baseline = input.pre_push_remote_tip;
      // Nothing was sent.
      if (ignored) return reply('rejected', tip ?? null, { error: ignored });
      const error = (pushed.stderr || pushed.stdout || '').trim().split('\n').pop() || 'git push failed';
      if (pushed.ok) {
        try { return reply('pushed', tip ?? input.sha, { head: input.sha, repository: await repository() }); }
        catch { return reply('unknown', tip ?? null); }
      }
      if (tip === undefined) return reply('unknown', null);
      // A refused push and a remote that is verifiably where it was before settle this attempt,
      // even when that tip already equals the pushed commit: the ref alone would prove nothing.
      // A timeout, a signal or a remote that moved never counts as a rejection.
      if (refused && tip === baseline) return reply('rejected', tip, { error });
      if (tip !== baseline && tip && (tip === input.sha || await ancestor(input.sha, tip))) {
        try { return reply('pushed', tip, { head: input.sha, repository: await repository() }); }
        catch { return reply('unknown', tip); }
      }
      return reply('unknown', tip);
    }
    if (action === 'push') {
      const ignored = await require('./lib/base-switch').publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync, { branch });
      if (ignored) throw new Error(ignored);
      const owned = this.writers.admit('push', input.thread_id, { paths: [worktree, repo] });
      try {
        await owned.ready;
        const result = await commandAsync('git', ['-C', worktree, 'push', 'origin', `${input.sha}:refs/heads/${branch}`], { onSpawn: child => this.writers.track(owned, child) });
        if (!result.ok) throw new Error((result.stderr || result.stdout).trim().split('\n').pop() || 'git command failed');
      } finally { await owned.leave(); }
      return { head: input.sha, repository: await repository() };
    }
    if (action === 'inspect') {
      const remote = await this.fetchHandoffBranch(repo, branch);
      const contains = remote.remote_has_branch && await ancestor(head, remote.remote_tip);
      let picked_up_at = null;
      if (contains && remote.remote_tip !== head) {
        const commits = await run('rev-list', '--reverse', '--ancestry-path', `${head}..${remote.remote_tip}`);
        if (commits) picked_up_at = await run('show', '-s', '--format=%cI', commits.split('\n')[0]);
      }
      let local_head = null; let worktree_exists = false;
      if (worktree) {
        const top = await git('-C', worktree, 'rev-parse', '--show-toplevel');
        const actual = await git('-C', worktree, 'rev-parse', '--verify', 'HEAD');
        if (top.ok && path.resolve(top.stdout.trim()) === path.resolve(worktree) && actual.ok) { worktree_exists = true; local_head = actual.stdout.trim(); }
      }
      if (!local_head) { const local = await git('rev-parse', '--verify', `refs/heads/${branch}`); if (local.ok) local_head = local.stdout.trim(); }
      if (!local_head) local_head = input.fallback_head || null;
      let relation = null;
      if (local_head) relation = local_head === head ? 'same' : await ancestor(head, local_head) ? 'behind' : await ancestor(local_head, head) ? 'ahead' : 'diverged';
      return { repository: await repository(), ...remote, remote_contains_head: !!contains, picked_up_at, local_head, worktree_exists, relation, ...await statuses(head, slug) };
    }
    return { result: 'failed', error: 'Action is not implemented.' };
  }
  updateFile() { return path.join(this.stateDir, 'auto-update-state.json'); }
  async updateState() {
    const state = await readJson(this.updateFile(), { state: 'idle' });
    if (state.state === 'updating' && state.pid) {
      let dead = false;
      try { process.kill(state.pid, 0); } catch (e) { if (e.code === 'ESRCH') dead = true; else if (e.code !== 'EPERM') throw e; }
      if (dead) {
        const error = 'Previous update stopped before finishing. Check auto-update.log and try again.';
        Object.assign(state, { state: 'error', error_phase: 'run', last_failed_sha: state.target_sha, last_failed_error: error, failed_at: new Date().toISOString(), error });
        await atomicWrite(this.updateFile(), json(state));
      }
    }
    return state;
  }
  updateServing() {
    try { const s = JSON.parse(fs.readFileSync(process.env.WHEELCHAIR_SERVING_FILE || path.join(os.homedir(), '.cache', 'agent-graphs', '.serving'), 'utf8')); return s.serve === true && typeof s.origin === 'string' && s.origin.length > 0; } catch { return false; }
  }
  updateCanonical() {
    const root = path.resolve(this.root), base = path.resolve(os.homedir(), '.local', 'state', 'wheelchair', 'worktrees');
    try { return root !== base && !root.startsWith(base + path.sep) && fs.lstatSync(path.join(root, '.git')).isDirectory(); } catch { return false; }
  }
  async updateCheck(input, previous) {
    if (!input || typeof input !== 'object' || !['main', 'release'].includes(input.channel)) die('invalid channel');
    const root = this.root, git = (...args) => updateGit.git(root, ...args), channel = input.channel;
    const hub = typeof input.hub_boot_sha === 'string' && /^[0-9a-f]{40}$/.test(input.hub_boot_sha) ? input.hub_boot_sha : this.version;
    const head = git('rev-parse', 'HEAD'), main = updateGit.localMainSha(root);
    const tag = git('tag', '--points-at', hub, 'v*').split('\n').filter(Boolean)[0];
    const current_label = tag || (hub === head && updateGit.branch(root) === 'main' ? `main@${hub.slice(0, 7)}` : hub.slice(0, 7));
    const fields = {
      channel, current_sha: hub, current_label, last_checked_at: new Date().toISOString(),
      updated_at: previous.updated_at || null, target_sha: null, target_label: null, target_tag: null,
      note: null, ahead_of_release: false, update_available: false, error: null, error_phase: null,
      last_failed_sha: previous.last_failed_sha || null, last_failed_error: previous.last_failed_error || null,
      last_attempted_sha: previous.last_attempted_sha || null,
    };
    const save = async () => { await atomicWrite(this.updateFile(), json(fields)); return { ...fields, boot_sha: this.version, serving: this.updateServing() }; };
    const fail = async message => { Object.assign(fields, { state: 'error', error_phase: 'check', error: message }); return save(); };
    try {
      if (channel === 'main') {
        const result = await commandAsync('git', ['-C', root, 'fetch', '--no-tags', 'origin', 'main'], { timeout: 30000 });
        if (!result.ok) return fail((result.stderr || 'Could not fetch origin/main').trim());
        fields.target_sha = git('rev-parse', 'FETCH_HEAD'); fields.target_label = `main@${fields.target_sha.slice(0, 7)}`;
      } else {
        const result = await commandAsync('gh', ['release', 'view', '--json', 'tagName,isDraft,isPrerelease'], { cwd: root, timeout: 15000 });
        if (!result.ok) {
          if (/release not found/i.test(result.stderr)) { fields.state = 'up_to_date'; fields.note = 'No published releases found'; return save(); }
          return fail(`Could not check GitHub releases via gh: ${(result.stderr || 'gh failed').trim().split(/\r?\n/)[0]}`);
        }
        const release = JSON.parse(result.stdout);
        if (release.isDraft || release.isPrerelease || typeof release.tagName !== 'string' || !release.tagName || release.tagName.startsWith('-')) return fail('Could not check GitHub releases via gh: invalid published release');
        const fetched = await commandAsync('git', ['-C', root, 'fetch', '--no-tags', 'origin', 'tag', release.tagName], { timeout: 30000 });
        if (!fetched.ok) return fail(`Could not fetch release tag ${release.tagName}: ${(fetched.stderr || 'git fetch failed').trim().split(/\r?\n/)[0]}`);
        fields.target_sha = git('rev-list', '-n', '1', `refs/tags/${release.tagName}`); fields.target_label = release.tagName; fields.target_tag = release.tagName;
      }
      const target = fields.target_sha, shas = [hub, this.version, head, ...(channel === 'main' && main ? [main] : [])];
      if (!shas.every(sha => updateGit.atOrBehind(root, sha, target))) {
        if (channel === 'main') { fields.state = 'up_to_date'; fields.note = 'Your wheelchair folder is ahead of origin/main; waiting until origin/main catches up.'; }
        else { fields.state = 'ahead_of_release'; fields.ahead_of_release = true; fields.note = shas.some(sha => updateGit.isAncestor(root, target, sha)) ? `Ahead of latest release (${fields.target_label}). Switch to Main to pull latest commits, or wait for the next newer release.` : `Current commit is not an ancestor of ${fields.target_label}. Waiting for a newer release instead of overwriting.`; }
      } else {
        fields.update_available = [hub, this.version, head].some(sha => sha !== target) || previous.last_failed_sha === target;
        fields.state = fields.update_available ? 'update_available' : 'up_to_date';
        if (fields.update_available && previous.last_attempted_sha === target) { fields.error = previous.last_failed_error || `Previous update to ${fields.target_label} did not finish restarting. Press Update now to retry.`; fields.error_phase = 'run'; }
      }
      return save();
    } catch (e) { return fail(e.message); }
  }
  async updateApply(input, previous) {
    const root = this.root, git = (...args) => updateGit.git(root, ...args);
    if (!input || typeof input !== 'object' || !['main', 'release'].includes(input.channel) || typeof input.expected_target !== 'string' || !/^[0-9a-f]{40}$/.test(input.expected_target) || typeof input.target_label !== 'string' || !input.target_label) die('invalid update body');
    try {
      if (git('cat-file', '-t', input.expected_target) !== 'commit') die('invalid update target');
      if (input.channel === 'release' && (typeof input.target_tag !== 'string' || !input.target_tag || git('rev-list', '-n', '1', `refs/tags/${input.target_tag}`) !== input.expected_target)) die('invalid release tag');
    } catch { die('invalid update target'); }
    if (!this.updateServing()) return [409, { error: 'not_serving', message: 'Auto-update requires wheelchair to run as a background service. Run ./install.sh --serve on the hub machine first.' }];
    const refusal = updateGit.safety(root, input.channel, input.expected_target);
    if (refusal) { await atomicWrite(this.updateFile(), json({ ...previous, state: 'error', error_phase: 'run', error: refusal[1] })); return [409, { error: refusal[0], message: refusal[1] }]; }
    const from = git('rev-parse', 'HEAD'), args = [path.join(root, 'machine', 'update-runner.js'), '--root', root, '--state-file', this.updateFile(), '--log-file', path.join(this.stateDir, 'auto-update.log'), '--channel', input.channel, '--target-sha', input.expected_target, '--target-label', input.target_label, '--from-sha', from];
    if (input.channel === 'release') args.push('--target-tag', input.target_tag);
    const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', env: process.env }); child.unref();
    const state = { state: 'updating', pid: child.pid, started_at: new Date().toISOString(), channel: input.channel, from_sha: from, target_sha: input.expected_target, target_label: input.target_label, boot_sha: this.version, last_attempted_sha: input.expected_target, last_failed_sha: previous.last_failed_sha || null, last_failed_error: previous.last_failed_error || null, error: null, error_phase: null };
    await atomicWrite(this.updateFile(), json(state)); return [202, state];
  }
  async handle(request, response) {
    const url = new URL(request.url, 'http://machine.local');
    const pathBits = url.pathname.split('/').filter(Boolean);
    let planningGitInput;
    try {
      if (request.method === 'POST' && url.pathname === '/v1/report-logs') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request, 16 * 1024 * 1024);
        return send(response, 200, await require('./lib/report-logs').reportLogs(input, { ...this.options.reportLogs, stateDir: this.stateDir, root: ROOT }));
      }
      if (url.pathname.startsWith('/v1/update/')) {
        await this.authorize(request, 'hub');
        if (request.method === 'GET' && url.pathname === '/v1/update/status') return send(response, 200, { ...await this.updateState(), boot_sha: this.version, serving: this.updateServing() });
        if (request.method === 'POST' && ['/v1/update/check', '/v1/update/apply'].includes(url.pathname)) {
          const busy = { error: 'update_in_progress', message: 'An update check or install is already in progress.' };
          if (this.updateOpInFlight) return send(response, 409, busy);
          this.updateOpInFlight = true;
          try {
            if (!this.updateCanonical()) return send(response, 409, { error: 'worktree_checkout', message: 'Auto-update only runs from the canonical wheelchair checkout, not a worktree.' });
            const state = await this.updateState();
            if (state.state === 'updating' && state.pid) return send(response, 409, busy);
            const input = await bodyOf(request);
            if (url.pathname.endsWith('/check')) return send(response, 200, await this.updateCheck(input, state));
            const [status, result] = await this.updateApply(input, state); return send(response, status, result);
          } finally { this.updateOpInFlight = false; }
        }
      }
      if (request.method === 'GET' && url.pathname === '/health') return send(response, 200, { ok: true, comparison_launch: 1 });
      if (url.pathname === '/v1/diagram-sensitivity' && ['GET', 'POST'].includes(request.method)) {
        await this.authorize(request, 'hub');
        const script = this.options.sensitivityScript || path.join(ROOT, 'machine', 'sensitivity', 'set.sh');
        const failure = result => ({ error: result.stderr.trim().split(/\r?\n/).filter(Boolean).pop() || `writer exited ${result.status}` });
        if (request.method === 'GET') {
          const data = await commandAsync(script, ['--json'], { timeout: 30000 });
          if (!data.ok) return send(response, 422, failure(data));
          let report;
          try { report = JSON.parse(data.stdout); } catch { return send(response, 422, { error: 'invalid sensitivity report' }); }
          const plain = await commandAsync(script, ['--report'], { timeout: 30000 });
          // A disagreement is a successful structured report, but the plain report exits 1.
          if (!plain.ok && !(report.level === null && new Set(report.files.map(f => f.level).filter(Boolean)).size > 1)) return send(response, 422, failure(plain));
          return send(response, 200, { ...report, text: plain.stdout + plain.stderr });
        }
        const input = await bodyOf(request);
        if (!['ask', 'default', 'high'].includes(input.level)) return send(response, 400, { error: 'level must be ask, default, or high' });
        if (this.sensitivityWriting) return send(response, 409, { error: 'diagram sensitivity update already running' });
        this.sensitivityWriting = true;
        try {
          const result = await commandAsync(script, [input.level], { timeout: 30000 });
          return result.ok ? send(response, 200, { level: input.level, text: result.stdout }) : send(response, 422, failure(result));
        } finally { this.sensitivityWriting = false; }
      }
      if (pathBits[0] === 'v1' && pathBits[1] === 'harnesses' && pathBits[3] === 'install' && pathBits.length === 4 && ['GET', 'POST', 'DELETE'].includes(request.method)) {
        await this.authorize(request, 'hub');
        const provider = pathBits[2];
        if (!providers.includes(provider)) return send(response, 404, { error: 'unknown provider' });
        if (request.method === 'GET') return send(response, 200, harnessInstall.state(provider));
        if (request.method === 'DELETE') return harnessInstall.stopJob(provider) ? send(response, 202, { state: 'cancelling' }) : send(response, 409, { error: 'not installing' });
        if (!loadRecipes()[provider]) return send(response, 404, { error: 'no recipe' });
        const started_at = harnessInstall.start(provider);
        if (!started_at) return send(response, 409, { error: 'already installing' });
        return send(response, 202, { state: 'running', started_at });
      }
      if (request.method === 'GET' && url.pathname === '/v1/status') { await this.authorize(request, 'hub'); await this.reconcilePiExits(); return send(response, 200, await this.pollStatus()); }
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/unity-prep') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        return send(response, 200, await this.getUnityPrep()(input));
      }
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/godot-location') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.path !== 'string' || !input.path || !['read', 'save', 'clear'].includes(input.action) || (input.location !== undefined && typeof input.location !== 'string')) throw Object.assign(new Error('Invalid Godot location request.'), { status: 400 });
        return send(response, 200, await require('./lib/win-godot').location({ winEnv: this.win?.winEnv, stateDir: this.stateDir, project: input.path, action: input.action, location: input.location, supported: !!this.win?.detected?.wsl }));
      }
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/builtin-prep') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        const result = await require('./lib/builtin-tools').prepareBuiltinTool(input?.id, { getUnityPrep: () => this.getUnityPrep(), getUvxPrep: (id, args, label) => this.getUvxPrep(id, args, label) }, { path: input?.path, poll: !!input?.poll });
        return send(response, result.status, result.body);
      }
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/windows-status') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || !Array.isArray(input.tools) || input.tools.length > 100) throw Object.assign(new Error('tools must be an array of at most 100 items'), { status: 400 });
        const status = Object.create(null);
        if (!this.win?.detected?.kernel) return send(response, 200, { wsl: false, status });
        await Promise.all(input.tools.map(async tool => {
          if (!tool || typeof tool !== 'object' || typeof tool.id !== 'string') return;
          const target = windowsTarget(tool);
          if (!target) return;
          let result;
          if (!this.win.forwardReady()) result = { state: 'unavailable', reason: 'Windows bridge not available' };
          else {
            let timer;
            try {
              const checked = await Promise.race([this.win.forwards.check(target.port), new Promise(resolve => { timer = setTimeout(() => resolve({ ok: false, reason: `couldn't check Windows for port ${target.port}` }), this.windowsStatusTimeoutMs ?? 10000); })]);
              result = checked.ok ? { state: 'reachable' } : { state: 'unreachable', reason: checked.reason };
            } catch { result = { state: 'unreachable', reason: `couldn't check Windows for port ${target.port}` }; }
            finally { clearTimeout(timer); }
          }
          status[tool.id] = { ...result, ...this.win.forwards.status(target.port) };
        }));
        return send(response, 200, { wsl: true, status });
      }
      if (request.method === 'POST' && ['/v1/project-tools/read', '/v1/project-tools/save', '/v1/project-tools/remove-key', '/v1/project-tools/key-status'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        const action = url.pathname.endsWith('/read') ? 'read' : url.pathname.endsWith('/save') ? 'save' : url.pathname.endsWith('/key-status') ? 'keyStatus' : 'removeKey';
        if (action === 'read' || action === 'keyStatus') { const result = await this.projectTools[action](input); return send(response, result.status, result.body); }
        let identity;
        try { identity = await this.projectTools.identity(input.path); } catch { const result = await this.projectTools[action](input); return send(response, result.status, result.body); }
        const previous = this.projectToolsLocks.get(identity) || Promise.resolve();
        let release; const current = new Promise(resolve => { release = resolve; });
        this.projectToolsLocks.set(identity, current);
        await previous;
        try { const result = await this.projectTools[action](input); return send(response, result.status, result.body); }
        finally { if (this.projectToolsLocks.get(identity) === current) this.projectToolsLocks.delete(identity); release(); }
      }
      if (request.method === 'POST' && ['/v1/shared-keys/read', '/v1/shared-keys/save', '/v1/shared-keys/remove'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request), action = url.pathname.split('/').pop();
        if (action === 'read') { const result = await this.sharedKeysPage.read(input); return send(response, result.status, result.body); }
        const previous = this.sharedKeysLock;
        let release; this.sharedKeysLock = new Promise(resolve => { release = resolve; });
        await previous;
        let written;
        try { written = await this.sharedKeysPage.write(input, action === 'remove'); }
        finally { release(); }
        const result = await this.sharedKeysPage.listing(written, input);
        return send(response, result.status, result.body);
      }
      if (request.method === 'POST' && ['/v1/projects/validate-multi', '/v1/projects/scan-folder', '/v1/threads/changed-repos'].includes(url.pathname)) {
        await this.authorize(request, 'hub'); const input = await bodyOf(request);
        return send(response, 200, url.pathname.endsWith('validate-multi') ? await multiRepo.validate(input, commandAsync) : url.pathname.endsWith('scan-folder') ? await multiRepo.scan(input) : await multiRepo.changed(input, commandAsync));
      }
      if (request.method === 'GET' && url.pathname === '/v1/projects/browse') { await this.authorize(request, 'hub'); return send(response, 200, await projectSetup.browse(url.searchParams)); }
      if (request.method === 'POST' && ['/v1/projects/check-duplicate', '/v1/projects/clone', '/v1/projects/init'].includes(url.pathname)) {
        await this.authorize(request, 'hub'); const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || Array.isArray(input)) die('body must be a JSON object');
        if (url.pathname.endsWith('/check-duplicate')) return send(response, 200, await projectSetup.checkDuplicate(input));
        const result = await projectSetup.setup(input, url.pathname.endsWith('/clone') ? 'clone' : 'init'); return send(response, result.status, result.body);
      }
      if (request.method === 'GET' && url.pathname === '/v1/projects') { await this.authorize(request, 'hub'); return send(response, 200, await this.projects(url.searchParams)); }
      if (request.method === 'GET' && url.pathname === '/v1/spend') {
        await this.authorize(request, 'hub');
        const root = path.join(os.homedir(), '.wheelchair', 'accounts');
        const folders = await fsp.readdir(root, { withFileTypes: true }).catch(() => []);
        const spend = connectors.list().find(m => m.capabilities.spend);
        const entries = [{ account: `default-${spend.provider}`, dir: null }];
        for (const folder of folders) {
          if (!folder.isDirectory() || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(folder.name)) continue;
          const dir = path.join(root, folder.name);
          try { const meta = JSON.parse(await fsp.readFile(path.join(dir, 'wheelchair-account.json'), 'utf8')); if (meta.id === folder.name && meta.cli === spend.cli) entries.push({ account: meta.id, dir }); } catch {}
        }
        const accounts = await Promise.all(entries.map(async ({ account, dir }) => ({ account, ...await adapters[spend.cli].spend(dir) })));
        return send(response, 200, { accounts });
      }
      if (request.method === 'POST' && url.pathname === '/v1/model-catalog') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request), { account, cli } = input || {};
        if (typeof account !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(account) || !adapters[cli] || !Object.hasOwn(input, 'dir')) die('invalid account or cli');
        const dir = accountDir(input.dir, account);
        if ((!dir && account !== defaultAccount(cli)) || (dir && Object.keys(adapters).some(key => account === defaultAccount(key)))) die('invalid default account');
        return send(response, 200, await this.modelCatalog(cli, dir));
      }
      if (request.method === 'POST' && url.pathname === '/v1/usage') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid usage request');
        const { account, cli } = input;
        if (typeof account !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(account) || !connectors.manifest(cli)?.capabilities.usageProbe || !Object.hasOwn(input, 'dir')) die('invalid account or cli');
        const adapter = adapters[cli], dir = accountDir(input.dir, account);
        if ((!dir && account !== defaultAccount(cli)) || (dir && Object.keys(adapters).some(cli => account === defaultAccount(cli)))) die('invalid default account');
        if (input.split_quotas !== undefined && (input.split_quotas !== 1 || !adapters[cli]?.splitQuotas)) die('invalid split quotas request');
        if (input.split_quotas === 1) await this.observeSplitStatus(adapter, dir);
        const generation = this.signInGeneration.generation;
        try {
          const parsed = await adapter.usageProbe(dir, { ...(input.split_quotas === 1 ? { split_quotas: 1 } : {}), cwd: this.stateDir, timeout: this.options.usageProbeTimeout ?? 30000, ...(this.options[`${cli}UsageUrl`] ? { url: this.options[`${cli}UsageUrl`] } : {}) });
          if (input.split_quotas === 1) return send(response, 200, { split_quotas: 1, sign_in_generation: generation, pools: parsed.pools });
          const { reached, ...windows } = parsed;
          const reading = { account, at: new Date().toISOString(), ...windows };
          if (reached) reading.limited_until = limitedUntil(reading);
          return send(response, 200, { reading });
        } catch (error) { return send(response, 502, { error: error.message || 'usage probe failed' }); }
      }
      if (request.method === 'POST' && url.pathname === '/v1/preflight') { await this.authorize(request, 'hub'); const input = await bodyOf(request); const dir = accountDir(input.dir); const preflight = connectors.list().find(m => m.capabilities.preflight); const spec = connectors.machine(preflight.cli).preflightCommand(dir); const result = command(spec.file, spec.args, spec.env ? { env: spec.env } : {}); return send(response, result.ok ? 200 : 409, result); }
      if (request.method === 'POST' && url.pathname === '/v1/preview') { await this.authorize(request, 'hub'); const result = await this.preview(await bodyOf(request)); return send(response, result.status, result.body); }
      if (pathBits[0] === 'v1' && pathBits[1] === 'aside-turns') {
        await this.authorize(request, 'hub');
        const id = pathBits[2];
        const owner = Object.hasOwn(this.asideTurns.turns, id) ? this.asideTurns.turns[id].thread_id : null;
        if (request.method === 'POST' && pathBits.length === 2) { const input = await bodyOf(request); await this.waitForHarnessInstall(input.provider); const result = await this.asideTurns.start(input); return send(response, result.status, result.body); }
        if (pathBits.length === 3 && request.method === 'GET') return send(response, 200, this.asideTurns.result(this.asideTurns.get(pathBits[2])));
        if (pathBits.length === 3 && request.method === 'DELETE') {
          await this.withCleanupAdmission(url, owner, () => this.asideTurns.stop(id));
          return send(response, 200, { ok: true });
        }
        if (pathBits.length === 4 && pathBits[3] === 'retire-if-unadmitted' && request.method === 'POST') {
          return send(response, 200, await this.withCleanupAdmission(url, owner, () => this.asideTurns.retireIfUnadmitted(id)));
        }
        if (pathBits.length === 4 && pathBits[3] === 'ack' && request.method === 'POST') {
          await this.withCleanupAdmission(url, owner, () => this.asideTurns.ack(id));
          return send(response, 200, { ok: true });
        }
      }
      if (request.method === 'POST' && url.pathname === '/v1/logins') { await this.authorize(request, 'hub'); return send(response, 201, await this.startLogin(await bodyOf(request))); }
      if (pathBits[0] === 'v1' && pathBits[1] === 'logins' && pathBits[2]) {
        await this.authorize(request, 'hub'); const account = decodeURIComponent(pathBits[2]); const loginRecord = this.loginRecord(account); const loginTarget = `=wc-login-${account}:`;
        if (request.method === 'GET' && pathBits.length === 3) return send(response, 200, this.loginState(account));
        if (request.method === 'GET' && pathBits[3] === 'pane') return send(response, 200, { text: this.loginPane(account) });
        if (request.method === 'POST' && pathBits[3] === 'keys') { const input = await bodyOf(request); const r = this.tmux(['send-keys', '-t', loginTarget, String(input.keys || '')]); if (!r.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 }); return send(response, 200, { ok: true }); }
        if (request.method === 'POST' && pathBits[3] === 'code') {
          const input = await bodyOf(request); if (typeof input.code !== 'string' || !input.code) die('code required');
          const adapter = adapters[loginRecord.cli];
          if (adapters[loginRecord.cli]?.splitQuotas) { const pane = this.tmux(['capture-pane', '-p', '-J', '-t', loginTarget]); if (pane.ok && adapter.parseLogin(pane.stdout)) this.signInGeneration.challenge(); }
          if (adapter.codeNeedsPrompt) { const pane = this.tmux(['capture-pane', '-p', '-J', '-t', loginTarget]); if (!pane.ok || pane.stdout.includes('__wc_login_exit') || !adapter.parseLogin(pane.stdout)?.wantsCode) throw Object.assign(new Error('the sign-in screen has moved on; start again'), { status: 409 }); }
          const buffer = `wc-${crypto.randomUUID()}`;
          try {
            if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: input.code }).ok || !this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', loginTarget]).ok || !this.tmux(['send-keys', '-t', loginTarget, 'Enter']).ok) throw Object.assign(new Error('tmux submit failed'), { status: 409 });
          } catch (error) { this.tmux(['delete-buffer', '-b', buffer]); throw error; }
          return send(response, 200, { ok: true });
        }
      }
      if (request.method === 'POST' && url.pathname === '/v1/project-lead/refresh') {
        await this.authorize(request, 'hub'); const input = await bodyOf(request);
        if (typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir)) die('invalid project');
        input.multi_repo ? this.projectLead().multiFolder(input.multi_repo, threadName(input.thread_id)) : this.projectLead().folder(path.resolve(input.project_dir), input.thread_id);
        const result = input.multi_repo ? await this.projectLead().runMulti(input.multi_repo, threadName(input.thread_id), false) : await this.projectLead().run(input.project_dir, threadName(input.thread_id), false);
        return send(response, 200, input.multi_repo ? { ok: true, commits: result.commits } : { ok: true, commit: result.commit });
      }
      if (request.method === 'POST' && url.pathname === '/v1/planning-input') { await this.authorize(request, 'hub'); return send(response, 200, await planning.admit(await bodyOf(request), this.sessions, commandAsync)); }
      if (request.method === 'POST' && url.pathname === '/v1/sessions/retire-if-unadmitted') { await this.authorize(request, 'hub'); return send(response, 200, await this.retireIfUnadmitted(await bodyOf(request), { requestUrl: url })); }
      if (request.method === 'GET' && url.pathname === '/v1/native/inventory') {
        await this.authorize(request, 'hub');
        const report = await require('./native-inventory').machineReport(this).catch(() => null);
        return report ? send(response, 200, report) : send(response, 503, { error: 'inventory unavailable' });
      }
      if (request.method === 'POST' && ['/v1/sessions', '/v1/native/sessions'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const started = Date.now();
        let input;
        try {
          input = await bodyOf(request);
          if (url.pathname === '/v1/native/sessions' && input?.required_native_protocol !== 1)
            throw Object.assign(Error('required native protocol missing or unsupported'), { status: 409 });
          this.launchDiagnostic('machine-start-entry', 'start', input.attempt_id, started, 'received');
          await this.waitForHarnessInstall(connectors.manifest(input.cli)?.provider);
          const result = await this.start(input);
          this.launchDiagnostic('machine-start', 'start', input.attempt_id, started, 'success');
          if (response.destroyed) return;
          return send(response, 201, result);
        } catch (error) {
          await this.recordRecoveryRefusal(input, error);
          this.launchDiagnostic('machine-start', 'start', input?.attempt_id, started, error.status && error.status < 500 ? 'terminal-refusal' : 'failure', true);
          throw error;
        }
      }
      if (request.method === 'GET' && pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits.length === 4 && pathBits[3] === 'start-receipt') {
        await this.authorize(request, 'hub');
        return send(response, 200, this.comparisonReceipt(decodeURIComponent(pathBits[2]), url.searchParams.get('thread_id'), url.searchParams.get('role'), url.searchParams.get('attempt_id'), request.headers['x-wheelchair-start-token'], url.searchParams.get('started_by'), url.searchParams.get('started_by_instance')));
      }
      if (request.method === 'GET' && url.pathname === '/v1/sessions') { await this.authorize(request, 'hub'); await this.reconcilePiExits(); return send(response, 200, this.sessionList()); }
      if (request.method === 'POST' && url.pathname === '/v1/uploads/resolve') { await this.authorize(request, 'hub'); return send(response, 200, await this.resolveUploads(await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/uploads/handoff') { await this.authorize(request, 'hub'); return send(response, 200, await this.handoffUploads(await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/uploads') {
        await this.authorize(request, 'hub');
        const stored = await this.upload(url.searchParams.get('thread_id'), url.searchParams.get('name'), request, url.searchParams.get('vouched') === '1');
        return send(response, 201, { path: stored });
      }
      if (request.method === 'GET' && pathBits[0] === 'v1' && pathBits[1] === 'uploads' && pathBits.length === 4) {
        await this.authorize(request, 'hub');
        const id = threadName(decodeURIComponent(pathBits[2])); const name = decodeURIComponent(pathBits[3]);
        if (!/^[0-9]+-[A-Za-z0-9._-]+$/.test(name)) die('invalid file name');
        await this.requireCompletedHandoff(id, name);
        let file;
        for (const dir of ['uploads', 'kept']) {
          try { file = await fsp.open(path.join(this.stateDir, dir, id, name), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); break; }
          catch (error) { if (error.code === 'ENOENT') continue; if (error.code === 'ELOOP') throw Object.assign(new Error('not found'), { status: 404 }); throw error; }
        }
        if (!file) throw Object.assign(new Error('not found'), { status: 404 });
        const type = IMAGE_TYPES[path.extname(name).toLowerCase()];
        response.writeHead(200, { 'content-type': type || 'application/octet-stream', 'x-content-type-options': 'nosniff', ...(!type ? { 'content-disposition': `attachment; filename="${name.replace(/^\d+-/, '')}"` } : {}) });
        file.createReadStream().on('error', () => response.destroy()).pipe(response); return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/try') {
        await this.authorize(request, 'hub');
        let input;
        try { input = await bodyOf(request); } catch (error) { if (error.status === 400) error.status = 422; throw error; }
        if (input?.multi_repo || String(input?.project || '').startsWith('multi:') || Object.values(this.sessions).some(s => s.thread_id === input?.thread_id && s.repos)) throw Object.assign(new Error('Try is not supported for multi-repo threads yet'), { status: 422 });
        return send(response, 200, await this.tryService.handle(input));
      }
      if (request.method === 'POST' && ['/v1/branches', '/v1/branches/create'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (typeof input.project !== 'string' || !path.isAbsolute(input.project)) die('invalid project');
        return send(response, 200, url.pathname === '/v1/branches' ? await branches.list(input.project) : await this.inRepoQueue(path.resolve(input.project), () => branches.create(input.project, input)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/thread-round') { await this.authorize(request, 'hub'); const input = await bodyOf(request); return send(response, 200, await require('./lib/base-switch').guardRound(this, input, () => require('./lib/thread-round').startRound(this, input, { command, commandAsync }))); }
      if (request.method === 'POST' && url.pathname === '/v1/base-switch') { await this.authorize(request, 'hub'); return send(response, 200, await require('./lib/base-switch').run(this, await bodyOf(request), { commandAsync, gitIdentityArgs })); }
      if (request.method === 'POST' && url.pathname === '/v1/thread-branch') { const arrived = Date.now(); await this.authorize(request, 'hub'); const input = await bodyOf(request); return send(response, 200, await require('./lib/branch-rename').renameThreadBranch(this, input, { command, commandAsync, limitMs: this.branchRenameLimitMs - (Date.now() - arrived) })); }
      if (request.method === 'POST' && url.pathname === '/v1/handoff') {
        await this.authorize(request, 'hub');
        let input;
        try { input = await bodyOf(request); } catch (error) { if (error.status === 400) throw Object.assign(error, { status: 422, handoff: true }); throw error; }
        return send(response, 200, await this.handoff(input));
      }
      if (request.method === 'POST' && url.pathname === '/v1/plan-files') { await this.authorize(request, 'hub'); return send(response, 200, await planFiles(await bodyOf(request), this.sessions)); }
      if (request.method === 'POST' && url.pathname === '/v1/archive-confirmed') {
        await this.authorize(request, 'hub');
        const receipt = await this.archiveConfirmed.request(await bodyOf(request));
        return send(response, receipt.complete ? 200 : 202, receipt);
      }
      if (request.method === 'POST' && url.pathname === '/v1/archive') { await this.authorize(request, 'hub'); const input = await bodyOf(request); return send(response, 200, await this.archive(input.thread_id, input.keep, input.aside_turn_ids, input.cancel_attempts)); }
      if (pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits[2]) {
        const name = decodeURIComponent(pathBits[2]); await this.authorize(request, 'hub');
        if (pathBits[3] === 'message-start' && pathBits[4] === 'v1' && pathBits.length === 6) {
          const action = pathBits[5];
          if (request.method === 'GET' && action === 'capability') return send(response, 200, await this.messageStartRoute(name, action));
          if (request.method === 'GET' && action === 'status') return send(response, 200, await this.messageStartRoute(name, action, { version: Number(url.searchParams.get('version')), session_instance: url.searchParams.get('session_instance'), chain_id: url.searchParams.get('chain_id'), attempt_id: url.searchParams.get('attempt_id'), scan: url.searchParams.get('scan') === '1' }));
          if (request.method === 'POST' && ['submit', 'ack'].includes(action)) return send(response, 200, await this.messageStartRoute(name, action, await bodyOf(request)));
        }
        if (request.method === 'DELETE' && pathBits.length === 3 && url.searchParams.get('recovery_stop') === '1') {
          const result = await this.stopForVerifierRecovery(name, await bodyOf(request));
          return send(response, result.pending ? 202 : 200, result);
        }
        if (request.method === 'DELETE' && pathBits.length === 4 && pathBits[3] === 'follow-update-recovery') {
          const result = await this.stopFollowUpdate(name, await bodyOf(request), url);
          return send(response, result.pending ? 202 : 200, result);
        }
        if (request.method === 'DELETE' && pathBits.length === 3) {
          const draft = [this.sessions[name], this.startingMeta.get(name)].find(planning.isPlanning);
          const attempt = url.searchParams.get('attempt_id') ?? draft?.attempt_id;
          if (draft || url.searchParams.has('attempt_id')) {
            const threadId = url.searchParams.get('thread_id') ?? draft?.thread_id;
            const result = await this.withCleanupAdmission(url, draft?.thread_id || threadId, () => this.cancelPlanning(name, threadId, attempt));
            return send(response, result.pending ? 202 : 200, result);
          }
        }
        if (request.method === 'DELETE' && pathBits.length === 3) {
          const target = this.sessions[name] || this.startingMeta.get(name);
          const result = await this.withCleanupAdmission(url, target?.thread_id, () => this.stop(name), { required: target?.role === 'lead' });
          return send(response, result?.pending ? 202 : 200, result || { ok: true });
        }
        if (request.method === 'GET' && pathBits[3] === 'pane') {
          const value = url.searchParams.get('history');
          let history = 0;
          if (value !== null) {
            if (!/^\d+$/.test(value) || Number(value) > 2000) throw Object.assign(new Error('history must be 0-2000'), { status: 400 });
            history = Number(value);
          }
          const session = this.managed(name);
          if (!isSessionEnrolled(session)) {
            return send(response, 200, { pane: this.pane(name, true, history), typing: this.typing.paneMetadata(session, url.searchParams.get('typing_view'), url.searchParams.get('typing_generation')) });
          }
          let relayNeeded = false;
          const payload = await this.withSessionLock(name, () => this.withHookLock(name, async () => {
            const current = this.managed(name);
            const pane = this.pane(name, true, history);
            const plainPane = stripAnsi(pane);
            const adapter = adapters[current.cli];
            let screen = plainPane;
            let scrollback = 0;
            // Picker authorization uses the live screen coordinates. A history
            // frame can display Back only when that screen is its exact suffix.
            if (history && (current.lead_terminal?.active_prompt?.scope === 'model_picker'
              || adapter?.observeTerminalState?.(current, plainPane)?.overlay === 'model_picker')) {
              try { screen = stripAnsi(this.pane(name, true)); } catch { screen = ''; }
              const prefix = screen && plainPane.endsWith(screen) ? plainPane.slice(0, -screen.length) : null;
              scrollback = prefix === null || (prefix && !prefix.endsWith('\n'))
                ? null
                : prefix.split('\n').length - 1;
            }
            const obs = await this.leadTerminal.observePaneLocked(current, screen, adapter);
            relayNeeded = Boolean(obs?.relayNeeded);
            const meta = getTerminalPublicMetadata(current);
            if (scrollback === null) meta.permission_prompt = null;
            else if (scrollback && meta.permission_prompt?.scope === 'model_picker') {
              meta.permission_prompt.action_line = meta.permission_prompt.action_row + scrollback;
            }
            return { pane, ...meta, typing: this.typing.paneMetadata(current, url.searchParams.get('typing_view'), url.searchParams.get('typing_generation')) };
          }));
          if (relayNeeded) this.leadTerminal.scheduleRelay(name);
          return send(response, 200, payload);
        }
        if (request.method === 'GET' && pathBits[3] === 'transcript') return send(response, 200, await this.transcript(name, url.searchParams.get('offset') || 0, url.searchParams.get('known'), url.searchParams.get('tail') === '1'));
        if (request.method === 'POST' && pathBits[3] === 'switch' && pathBits.length === 4) return send(response, 202, await this.switchSession(name, await bodyOf(request)));
        if (request.method === 'GET' && pathBits[3] === 'switch' && pathBits.length === 5) return send(response, 200, this.getSwitchStatus(name, decodeURIComponent(pathBits[4])));
        if (request.method === 'POST' && pathBits[3] === 'compact' && pathBits.length === 4) return send(response, 200, await this.compact(name));
        if (request.method === 'POST' && pathBits[3] === 'succession' && pathBits.length === 4) {
          const input = await bodyOf(request);
          const result = await this.succession(name, input, { requestUrl: url });
          return send(response, result.state === 'busy' ? 409 : 200, result);
        }
        if (request.method === 'POST' && pathBits[3] === 'restart' && pathBits.length === 4) {
          const input = await bodyOf(request);
          return send(response, 200, await this.restartSession(name, input, { requestUrl: url }));
        }
        if (request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4) {
          const input = await bodyOf(request);
          if (input.follow_update === true) return send(response, 200, await this.submitFollowUpdate(name, input));
          const result = await this.submit(name, String(input.text || ''), { submitId: input.submit_id, midTurn: input.mid_turn === true, restartContext: input.restart_context === true });
          return send(response, 200, result);
        }
        if (request.method === 'GET' && pathBits[3] === 'submit' && pathBits.length === 5) {
          return send(response, 200, await this.getSubmissionStatus(name, decodeURIComponent(pathBits[4]), { followUpdate: url.searchParams.get('follow_update') === '1' }));
        }
        if (request.method === 'POST' && pathBits[3] === 'typing' && pathBits.length === 4) {
          try { return send(response, 200, await this.typing.execute(name, await bodyOf(request))); }
          catch (error) { return send(response, error.status || 500, { error: error.message || String(error), ...(error.code ? { code: error.code } : {}), ...(error.typing ? { typing: error.typing } : {}), ...(error.refused ? { refused: true } : {}), ...(error.no_effect ? { no_effect: true } : {}), ...(error.reason ? { reason: error.reason } : {}), ...(error.guidance ? { guidance: error.guidance } : {}) }); }
        }
        if (request.method === 'POST' && pathBits[3] === 'keys') {
          const input = await bodyOf(request);
          const payload = typeof input === 'string'
            ? { keys: input }
            : {
                keys: String(input?.keys || ''),
                ...(input?.permission_prompt !== undefined ? { permission_prompt: input.permission_prompt } : {}),
                ...(input?.interrupt !== undefined ? { interrupt: input.interrupt } : {}),
              };
          return send(response, 200, await this.rawKeys(name, payload));
        }
      }
      if (pathBits[0] === 'v1' && pathBits[1] === 'managed-turns' && pathBits[2] && pathBits.length === 4 && request.method === 'POST') {
        await this.authorize(request, 'hub');
        const name = decodeURIComponent(pathBits[2]);
        const input = await bodyOf(request);
        if (pathBits[3] === 'submit') return send(response, 200, await this.managedSubmit(name, input));
        if (pathBits[3] === 'recover') return send(response, 200, await this.managedRecover(name, input));
      }
      if (pathBits[0] === 'v1' && pathBits[1] === 'native-helper-reviews' && pathBits.length === 3 && request.method === 'GET') {
        await this.authorize(request, 'hub');
        const thread = threadName(decodeURIComponent(pathBits[2]));
        return send(response, 200, { pending: await this.nativeOwners.helperReviews(thread) });
      }
      if (pathBits[0] === 'v1' && pathBits[1] === 'lead-input' && pathBits[2]) {
        await this.authorize(request, 'hub');
        const name = decodeURIComponent(pathBits[2]);
        const owner = this.nativeOwners.owners.get(name);
        if (this.nativeOwners.reserved(name) || this.sessions[name]?.transport === 'native') {
          if (!owner?.account || !this.nativeOwners.matches(owner, this.sessions[name])) {
            return send(response, 409, { error: 'unverified native session' });
          }
          const native = require('./lib/native/lead');
          if (request.method === 'GET' && pathBits.length === 3) return send(response, 200, await native.status(this.nativeOwners, owner));
          if (request.method === 'GET' && pathBits[3] === 'review' && pathBits.length === 4) {
            const state = await this.nativeOwners.command(owner.launch, { op: 'review' });
            return send(response, 200, { ...state, session_instance: owner.launch.instance, pane_generation: owner.launch.generation, account: owner.account });
          }
          if (request.method === 'POST' && pathBits[3] === 'consultation' && pathBits.length === 4) {
            return send(response, 200, await native.consultation(this.nativeOwners, owner, await bodyOf(request)));
          }
          if (request.method === 'POST' && pathBits[3] === 'answer' && pathBits.length === 4) return send(response, 202, await native.answer(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'POST' && pathBits[3] === 'interrupt' && pathBits.length === 4) return send(response, 200, await native.interrupt(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4) return send(response, 200, await native.submit(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'POST' && pathBits[3] === 'report-notice' && pathBits.length === 4) return send(response, 200, await native.reportNotice(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'GET' && pathBits[3] === 'receipts' && pathBits.length === 5) return send(response, 200, await native.receipt(this.nativeOwners, owner, decodeURIComponent(pathBits[4])));
          if (request.method === 'POST' && pathBits[3] === 'receipts' && pathBits[5] === 'finalize' && pathBits.length === 6) {
            return send(response, 200, await native.finalizeReceipt(this.nativeOwners, owner, decodeURIComponent(pathBits[4]), await bodyOf(request)));
          }
          return send(response, 409, { error: 'unsupported native operation' });
        }
        if (request.method === 'GET' && pathBits.length === 3) return send(response, 200, await leadInput.getLeadInputStatus(this, name, { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'enroll' && pathBits.length === 4) return send(response, 200, await leadInput.enrollLeadInput(this, name, await bodyOf(request), { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4) return send(response, 200, await leadInput.submitLeadInput(this, name, await bodyOf(request), { adapters, defaultAccount }));
        if (request.method === 'GET' && pathBits[3] === 'receipts' && pathBits.length === 5) return send(response, 200, await leadInput.getLeadInputReceipt(this, name, decodeURIComponent(pathBits[4]), { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'receipts' && pathBits[5] === 'finalize' && pathBits.length === 6) return send(response, 200, await leadInput.finalizeLeadInputReceipt(this, name, decodeURIComponent(pathBits[4]), await bodyOf(request), { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'consultation' && pathBits.length === 4) return send(response, 200, await leadInput.submitConsultation(this, name, await bodyOf(request), { adapters, defaultAccount }));
      }
      if (request.method === 'POST' && url.pathname === '/v1/commands/start') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.commands.start(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/commands/cancel') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.commands.cancel(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/commands/decline') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.commands.decline(await bodyOf(request)));
      }
      if (request.method === 'POST' && pathBits[0] === 'v1' && pathBits[1] === 'sudo' && pathBits.length === 4 && pathBits[3] === 'cancel' && /^[0-9a-f]{32}$/.test(pathBits[2])) {
        await this.authorize(request, 'hub');
        const scope = await bodyOf(request);
        try { return send(response, 200, await this.sudo.cancel(pathBits[2], typeof scope?.thread_id === 'string' ? scope.thread_id : undefined)); }
        catch (error) { if (!error.status) throw Object.assign(new Error('sudo helper unavailable'), { status: 503 }); throw error; }
      }
      if (request.method === 'POST' && url.pathname === '/v1/private-secret') {
        await this.authorize(request, 'hub');
        const result = await privateSecret.handleHubAction(privateSecret.defaultSocketPath(this.privateSecretSocket), await bodyOf(request));
        return send(response, result.status, result.body);
      }
      if (request.method === 'POST' && url.pathname === '/v1/comparison/repair-task') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.comparison.repairTask(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/report-lookup') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.verifierReports.lookup(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/comparisons/recovery') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (input?.action === 'preserve') return send(response, 200, await this.comparison.recovery(input));
        const { thread_id: owner, binding } = input || {};
        const session = this.comparison.recoverySession(owner, binding);
        if (input.action === 'stop-status') {
          return send(response, 200, { state: this.recoveryStopConfirmed(session, binding) ? 'stopped' : 'pending' });
        }
        if (input.action !== 'reconcile') die('invalid comparison recovery action');
        if (session.transport === 'native') {
          if (this.archiveInputClosed(owner)) return send(response, 200, { state: 'unresolved', reason: 'Original source is in Archive custody.' });
          return send(response, 200, require('./lib/native/build').verifierReport(this, session));
        }
        return send(response, 200, await this.verifierReports.reconcile(owner, binding));
      }
      if (request.method === 'POST' && ['/v1/comparisons/checkpoint', '/v1/comparisons/verifier-report', '/v1/comparisons/heads', '/v1/comparisons/abandon', '/v1/comparisons/omit'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const op = { checkpoint: 'checkpoint', 'verifier-report': 'verifierReport', heads: 'heads', abandon: 'abandon', omit: 'omit' }[url.pathname.split('/').pop()];
        return send(response, 200, await this.comparison[op](await bodyOf(request)));
      }
      if (url.pathname.startsWith('/v1/agent/')) {
        const agent = await this.authorize(request, 'agent');
        if (agent.project_lead_helper && !['/v1/agent/hooks', '/v1/agent/attachment'].includes(url.pathname)) throw Object.assign(new Error("a project-lead helper can't do that"), { status: 403 });
        if (agent.project_lead && !['/v1/agent/project-lead', '/v1/agent/hooks', '/v1/agent/cards', '/v1/agent/session', '/v1/agent/attachment'].includes(url.pathname)) throw Object.assign(new Error("a project lead can't do that"), { status: 403 });
        if (planning.isPlanning(agent) && !planning.AGENT_ROUTES.has(url.pathname)) {
          if (request.method === 'POST' && url.pathname === '/v1/agent/git') planningGitInput = await bodyOf(request);
          if (planningGitInput?.operation !== 'authorize-coordinator-shell') throw Object.assign(new Error("a planning drafter can't do that"), { status: 403 });
        }
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/attachment') {
        const agent = await this.authorize(request, 'agent');
        return send(response, 200, await this.readAttachment(agent, await bodyOf(request)));
      }
      if (request.method === 'POST' && ['/v1/agent/comparisons/intake', '/v1/agent/comparisons/status', '/v1/agent/comparisons/publish'].includes(url.pathname)) {
        const agent = await this.authorize(request, 'agent');
        const op = url.pathname.split('/').pop();
        return send(response, 200, await this.comparison[op](agent, await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/gallery') {
        const agent = await this.authorize(request, 'agent');
        if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may publish mockups'), { status: 403 });
        const input = await bodyOf(request);
        const unavailable = { error: 'could not confirm acceptance; run the same command again' };
        if (!this.config.hub_url) return send(response, 503, unavailable);
        try {
          const payload = { session: agent.name, thread_id: agent.thread_id, op: input.op, ...Object.fromEntries(['result_id', 'set', 'caption', 'reply_to', 'notes', 'question_id', 'decision', 'message_id', 'version_id', 'group_id'].filter(key => input[key] !== undefined).map(key => [key, input[key]])) };
          const relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/gallery`, 'POST', { [HUB_HEADER]: await this.secret() }, payload, 30000);
          if (relay.status >= 500) return send(response, 503, unavailable);
          let body; try { body = JSON.parse(relay.body || '{}'); } catch { body = { error: relay.body || 'hub returned invalid JSON' }; }
          return send(response, relay.status >= 200 && relay.status < 300 ? 200 : relay.status, body);
        } catch { return send(response, 503, unavailable); }
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/cards') {
        const agent = await this.authorize(request, 'agent');
        const relayKey = Symbol('card relay');
        const relay = { session: agent.name, thread_id: agent.thread_id, delivery_id: crypto.randomUUID() };
        this.pendingCardRelays.set(relayKey, relay);
        try {
        let input = await bodyOf(request);
        delete input.follow_update_submit_id;
        if (Object.hasOwn(input, 'comparison_result')) throw Object.assign(new Error('comparison result identity is private'), { status: 422 });
        if (agent.role === 'worker' && agent.comparison_build?.mode === 'comparison' && input.kind === 'result' && input.outcome === 'done') {
          const prepared = await this.withSessionLock(agent.name, async () => {
            const current = this.sessions[agent.name];
            if (!this.comparison?.journal || !current || current.session_instance !== agent.session_instance) throw Object.assign(new Error('comparison result intake unavailable'), { status: 503 });
            return prepareWorkerResult(this.comparison.journal, current, input, {
              isLive: session => session.transport === 'native' ? require('./lib/native/build').alive(this, session)
                : this.liveTmux()?.has(session.name) === true && this.comparisonPaneMatches(session),
            });
          });
          relay.delivery_id = prepared.receipt.delivery_id;
          const result = await this.relayComparisonWorkerResult(prepared.relay);
          return send(response, result.status, result.body);
        }
        if (input.delivery_id) relay.delivery_id = input.delivery_id;
        if (planning.isPlanning(agent) && !(input.kind === 'result' && input.task === 'planning' && input.commit === undefined && input.commits === undefined)) throw Object.assign(new Error('a planning drafter can only send its planning result'), { status: 403 });
        let cardFence = null;
        if (agent.project_lead) {
          if (!['question', 'needs', 'resolve', 'retract', 'file', 'image'].includes(input.kind)) throw Object.assign(new Error("a project lead can't do that"), { status: 403 });
          cardFence = await leadInput.followUpdateFenceMode(this.sessions[agent.name], { service: this, adapters, defaultAccount });
          if (cardFence.mode === 'read-only') {
            throw Object.assign(new Error('project lead cannot post cards during a follow-update turn'), { status: 403 });
          }
          if (cardFence.mode === 'delegated') {
            if (!['question', 'needs', 'resolve', 'retract'].includes(input.kind)) {
              throw Object.assign(new Error('project lead cannot post that card kind during a delegated follow-update turn'), { status: 403 });
            }
            input.follow_update_submit_id = cardFence.submit_id;
          }
        }
        if (input.kind !== 'file') delete input.warnings;
        if (input.kind === 'approval' && agent.role === 'lead') {
          const warnings = [];
          if (this.platform === 'linux') {
            const { missing, openboxInstalled } = screenTools();
            if (missing.length) warnings.push(`Screens won't work on ${os.hostname()}: missing ${missing.join(', ')}. Builds that don't use a screen are unaffected.`);
            else if (!openboxInstalled) warnings.push(`Screens on ${os.hostname()} have no window manager, so apps that need one may misbehave. Optional: sudo apt install openbox.`);
            if (this.win.detected.kernel && agent.worktree) {
              const { mount } = this.win.detected;
              const { mcp } = await readProjectMcp(agent.worktree, { wsl: true, mount, kernel: !!this.win?.detected?.kernel });
              if (hasWindowsProgram(mcp, { mount })) {
                let health = this.win.bridgeHealth();
                if (health.ok === null) health = await this.win.bridgeHealthWait(15000);
                if (health.ok === false) warnings.push(`The Windows bridge won't work on ${os.hostname()}: ${health.reason}. Builds that don't use Windows are unaffected.`);
              }
            }
          }
          if (warnings.length) input.warnings = warnings.slice(0, 10);
        }
        if (input.kind === 'image') input = await this.copyImage(agent, input);
        if (input.kind === 'file') {
          if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may post a file card'), { status: 403 });
          const extra = Object.keys(input).find(key => !['kind', 'path', 'title'].includes(key));
          if (extra) throw Object.assign(new Error(`field ${extra} is not allowed`), { status: 422 });
          if (typeof input.title !== 'string' || !input.title.trim()) throw Object.assign(new Error('title is required'), { status: 422 });
          input = await this.copyFile(agent, input);
        }
        if (input.kind === 'sudo') {
          if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may post a sudo card'), { status: 403 });
          if (this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
          try { input = { ...input, ...await this.sudo.register(input, agent.thread_id) }; }
          catch (error) {
            if (error.status) throw error;
            throw Object.assign(new Error(`sudo helper not installed on ${os.hostname()}; the user installs it once with: sudo ${ROOT}/sudo-helper/install.sh`), { status: 503 });
          }
        }
        if (input.kind === 'private_secret') {
          if (this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
          if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may post a private_secret card'), { status: 403 });
          privateSecret.validateCardPayload(input);
        }
        input.delivery_id ||= relay.delivery_id;
        const synchronous = ['done', 'package_done', 'lesson', 'permit', 'post_verify', 'resolve', 'disposition'].includes(input.kind) || cardFence?.mode === 'delegated';
        const activeCards = this.spoolActive('cards');
        const owner = agent.thread_id || null;
        if (activeCards.has(owner) && !synchronous) {
          const queued = await this.spool('cards', { ...input, session: agent.name, thread_id: agent.thread_id });
          this.drainSpool('cards').catch(error => this.log(error));
          return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
        }
        const busy = activeCards.has(owner);
        if (!busy) activeCards.add(owner);
        try {
        const cardDir = path.join(this.stateDir, 'spool', 'cards');
        const files = (await fsp.readdir(cardDir).catch(() => [])).filter(f => f.endsWith('.json'));
        const cards = await Promise.all(files.map(file => readJson(path.join(cardDir, file), null)));
        const behind = busy || cards.some(card => card && this.spoolOwner('cards', card) === owner)
          || (await this.pendingWorkerReports()).some(report => (report.scope?.thread_id || null) === owner);
        if (synchronous) {
          const unavailable = { error: ({
            done: 'the app is unreachable; the done card was not recorded; try again in a minute',
            package_done: 'the app is unreachable; the package_done card was not recorded; try again in a minute',
            lesson: 'the app did not confirm the lesson; run the same card again in a minute (repeating it is safe)',
            permit: 'the app is unreachable; the permit card was not recorded; try again in a minute',
            post_verify: 'the app is unreachable; the post_verify card was not recorded; try again in a minute',
            resolve: 'the app is unreachable; the resolve card was not recorded; try again in a minute',
            disposition: 'the app is unreachable; the disposition card was not recorded; try again in a minute',
          })[input.kind] || 'the app is unreachable; the card was not recorded; try again in a minute' };
          if (behind || !this.config.hub_url) return send(response, 503, unavailable);
          try {
            const payload = { ...input, session: agent.name, thread_id: agent.thread_id, delivery_id: input.delivery_id || crypto.randomUUID() };
            const relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/cards`, 'POST', { [HUB_HEADER]: await this.secret() }, payload, this.syncCardTimeoutMs);
            if (relay.status >= 500) return send(response, 503, unavailable);
            let body; try { body = JSON.parse(relay.body || '{}'); } catch { body = { error: relay.body || 'hub returned invalid JSON' }; }
            return send(response, relay.status, body);
          } catch { return send(response, 503, unavailable); }
        }
        if (behind) { const queued = await this.spool('cards', { ...input, session: agent.name, thread_id: agent.thread_id }); return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id }); }
        const queued = await this.spool('cards', { ...input, session: agent.name, thread_id: agent.thread_id });
        if (!this.config.hub_url) return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
        try {
          const relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/cards`, 'POST', { [HUB_HEADER]: await this.secret() }, queued.payload, this.cardTimeoutMs);
          let body; try { body = JSON.parse(relay.body || '{}'); } catch { body = { error: relay.body || 'hub returned invalid JSON' }; }
          if (relay.status >= 200 && relay.status < 300) { await this.sudo.accepted(queued.payload); await fsp.unlink(queued.file); return send(response, relay.status, body); }
          if ([500, 502, 503, 504].includes(relay.status)) return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
          if (relay.status >= 400 && relay.status < 500) { await this.sudo.dropped(queued.payload); await this.rejectSpool('cards', path.basename(queued.file), body.error || `hub refused (${relay.status})`); }
          return send(response, relay.status, body);
        } catch {
          return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
        }
        } finally {
          if (!busy) {
            activeCards.delete(owner);
            this.drainSpool('cards').catch(error => this.log(error));
          }
        }
        } finally { this.pendingCardRelays.delete(relayKey); }
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/hooks') {
        const agent = await this.authorize(request, 'agent');
        const receivedAt = nowIso();
        const input = await bodyOf(request);
        return send(response, 202, adapters[agent.cli]?.turnPoller ? { ignored: true } : await this.hook(agent.name, input, { receivedAt, receiptSource: 'direct' }));
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/win') { const agent = await this.authorize(request, 'agent'); if (agent.repos) return send(response, 422, { error: 'Windows bridge is not supported on multi-repo threads yet' }); return send(response, 200, await this.win.handle(agent, await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/screen') { const agent = await this.authorize(request, 'agent'); return send(response, 200, await this.screens.handle(agent, await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/tools') { const agent = await this.authorize(request, 'agent'); await bodyOf(request); return send(response, 200, { worktree: (agent.primary_worktree || agent.worktree), shared_copy: agent.shared_tools?.copy || null, keyed_unavailable: machineKeyedTools(agent) ? null : adapters[agent.cli].keyedToolsReason?.(agent) || null, keyed_run: machineKeyedTools(agent) ? 'machine' : 'local' }); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/private-tool') {
        const agent = await this.authorize(request, 'agent');
        if (agent.role !== 'lead' || agent.project_lead || agent.assistant) throw Object.assign(new Error('only a thread lead may use private tools'), { status: 403 });
        const input = await bodyOf(request);
        const action = input?.action;
        if (!['list', 'propose', 'call'].includes(action)) throw Object.assign(new Error('invalid private tool action'), { status: 400 });
        const sock = privateSecret.defaultSocketPath();
        let res;
        if (action === 'list') {
          try { res = await privateSecret.callBroker(sock, 'list', {}); }
          catch (error) { return send(response, 503, { error: error.message || 'private secret service unavailable' }); }
          if (!res.body?.ok) return send(response, 422, { error: res.body?.error || 'private-list failed' });
          return send(response, 200, res.body);
        }
        if (action === 'propose') {
          if (!privateSecret.isPlainObject(input.proposal)) throw Object.assign(new Error('proposal must be a JSON object'), { status: 400 });
          if (Buffer.byteLength(JSON.stringify(input.proposal), 'utf8') > privateSecret.MAX_PROPOSAL_BYTES) throw Object.assign(new Error('proposal exceeds 64 KiB'), { status: 400 });
          try { privateSecret.validateProposal(input.proposal); }
          catch (error) { throw Object.assign(new Error(error.message || 'invalid proposal'), { status: 422 }); }
          try { res = await privateSecret.callBroker(sock, 'propose', input.proposal); }
          catch (error) { return send(response, 503, { error: error.message || 'private secret service unavailable' }); }
          if (!res.body?.ok) return send(response, 422, { error: res.body?.error || 'private-propose failed' });
          return send(response, 200, res.body);
        }
        const { tool_id: toolId, revision, operation_id: operationId } = input;
        if (![toolId, revision, operationId].every(v => typeof v === 'string' && v.trim())) {
          throw Object.assign(new Error('private-call requires tool_id, revision and operation_id'), { status: 400 });
        }
        let callArgs;
        try { callArgs = privateSecret.validateCallArgs(input.args === undefined ? {} : input.args); }
        catch (error) { throw Object.assign(new Error(error.message || 'invalid private-call args'), { status: 422 }); }
        try {
          res = await privateSecret.callBroker(sock, 'call', { tool_id: toolId, revision, operation_id: operationId, args: callArgs });
        } catch (error) {
          return send(response, 503, { ok: false, error: error.message || 'private-call failed', unknown_outcome: Boolean(error.unknown_outcome) });
        }
        const body = res.body || {};
        if (!body.ok) return send(response, 422, { ok: false, error: body.error || 'private-call failed', ...(body.unknown_outcome ? { unknown_outcome: true } : {}) });
        return send(response, 200, {
          ok: true,
          http_status: body.http_status,
          data_available: body.data_available,
          data: body.data_available ? (body.data ?? null) : null,
        });
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/tools/run') {
        const agent = await this.authorize(request, 'agent');
        const controller = new AbortController();
        let runs = this.toolRuns.get(agent.name);
        if (!runs) this.toolRuns.set(agent.name, runs = new Set());
        runs.add(controller);
        const closed = () => { if (!response.writableEnded) controller.abort(); };
        response.on('close', closed);
        try {
          const refuse = (status, error) => { if (!response.destroyed) send(response, status, { error }); };
          const alive = this.isAgentLive(agent);
          if (alive !== true) return refuse(403, 'this session has ended');
          if (!machineKeyedTools(agent)) return refuse(403, "this session can't run keyed tools through the machine");
          const input = await bodyOf(request);
          const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
          if (typeof input?.name !== 'string') return refuse(400, 'invalid name');
          if (!object(input.input)) return refuse(400, 'invalid input');
          if (!object(input.env) || !Object.values(input.env).every(value => typeof value === 'string') || !Object.hasOwn(input.env, 'PATH')) return refuse(400, 'invalid env');
          const found = await folderTools.discover({ worktree: (agent.primary_worktree || agent.worktree), shared: agent.shared_tools?.copy, path: input.env.PATH });
          const row = found.rows.find(row => row.name === input.name && row.status !== 'hidden');
          if (!row) return refuse(404, `unknown tool: ${input.name}`);
          if (row.status !== 'ok') return refuse(422, `${row.name}: ${row.reason}`);
          if (row.kind !== 'script') return refuse(422, 'server tools must be used through MCP or check');
          if (!row.tool.keys.length) return refuse(422, `${row.name} has no keys; run it with wc.js tool run in your own shell`);
          const storeName = folderTools.toolKeyStore(row, !!agent.shared_tools?.own);
          const store = storeName === 'shared' ? await readSharedKeys(this.stateDir) : await readKeyStore(this.stateDir, await projectIdentity((agent.primary_worktree || agent.worktree)));
          const missing = row.tool.keys.filter(key => !Object.hasOwn(store.keys, key) || usableReason(store.keys[key]));
          if (missing.length) return refuse(422, `tool ${row.name} needs ${missing.length === 1 ? 'key' : 'keys'} ${missing.join(', ')}, not set on this machine`);
          const env = toolEnv(input.env, (agent.primary_worktree || agent.worktree)), keys = [];
          for (const key of row.tool.keys) { env[key] = store.keys[key]; keys.push(store.keys[key]); }
          if (controller.signal.aborted) return refuse(403, 'this session has ended');
          installExitHandlers();
          const result = await runScript({ dir: row.dir, tool: row.tool, input: input.input, env, keys, signal: controller.signal });
          if (response.destroyed) return;
          if (result.refused) return refuse(422, result.refused);
          return send(response, 200, { ok: result.ok, text: result.text, stderr: result.stderr, code: result.code, signal: result.signal, timed_out: result.timedOut, truncated: result.truncated });
        } finally { response.off('close', closed); runs.delete(controller); if (!runs.size) this.toolRuns.delete(agent.name); }
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/tool-keys') { const agent = await this.authorize(request, 'agent'); await bodyOf(request); const found = await folderTools.discover({ worktree: (agent.primary_worktree || agent.worktree), shared: agent.shared_tools?.copy, path: await this.tmuxPath() }); const rows = found.rows.filter(row => row.tool?.keys.length); const result = []; for (const row of rows) { const storeName = folderTools.toolKeyStore(row, !!agent.shared_tools?.own); const store = storeName === 'shared' ? await readSharedKeys(this.stateDir) : await readKeyStore(this.stateDir, await projectIdentity((agent.primary_worktree || agent.worktree))); result.push({ name: row.name, source: row.source, store: storeName, keys: row.tool.keys.map(name => { const reason = Object.hasOwn(store.keys, name) ? usableReason(store.keys[name]) : 'not set on this machine'; return { name, set: reason === null, reason }; }) }); } return send(response, 200, { tools: result }); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/git') { const agent = await this.authorize(request, 'agent'); return send(response, 200, await this.git(agent, planningGitInput || await bodyOf(request))); }
      if (request.method === 'POST' && ['/v1/agent/assistant', '/v1/agent/project-lead', '/v1/agent/package', '/v1/agent/board'].includes(url.pathname)) {
        const agent = await this.authorize(request, 'agent');
        const input = await bodyOf(request);
        if (url.pathname === '/v1/agent/project-lead') delete input.follow_update_submit_id;
        if (url.pathname === '/v1/agent/board' && (agent.project_lead || agent.assistant)) throw Object.assign(new Error('only a thread lead may do that'), { status: 403 });
        if (url.pathname === '/v1/agent/project-lead') {
          const fence = await leadInput.followUpdateFenceMode(this.sessions[agent.name], { service: this, adapters, defaultAccount });
          if (fence.mode === 'read-only' && !['threads', 'thread', 'thread-overview', 'board', 'follows', 'follow-history', 'delegations', 'memory', 'schedules'].includes(input?.action)) {
            throw Object.assign(new Error('project lead cannot perform state-changing actions during a follow-update turn'), { status: 403 });
          }
          if (fence.mode === 'delegated') {
            if (input?.action === 'consult-reply') {
              throw Object.assign(new Error('project lead cannot settle consultations during a follow-update turn'), { status: 403 });
            }
            input.follow_update_submit_id = fence.submit_id;
          }
        }
        if (!this.config.hub_url) return send(response, 503, { error: 'hub unavailable' });
        let relay;
        const relayPath = { '/v1/agent/assistant': 'assistant', '/v1/agent/project-lead': 'project-lead', '/v1/agent/package': 'package', '/v1/agent/board': 'board' }[url.pathname];
        if (url.pathname === '/v1/agent/project-lead' && input.action === 'memory-correct') {
          delete input._memory_turn;
          const current = this.sessions[agent.name];
          if (current === agent && agent.project_lead && agent.status === 'ready' && !agent.end_reason) {
            const binding = submitBinding(agent);
            let proof = null;
            if (agent.transport === 'native' && this.nativeOwners) {
              const owner = this.nativeOwners.owners.get(agent.name);
              if (this.nativeOwners.matches(owner, agent) && !owner.stopped) {
                try {
                  const state = await this.nativeOwners.inspect(owner.launch);
                  if (state.process === 'running' && state.work === 'active' && state.turn && !state.follow) {
                    const saved = this.nativeOwners.saved(owner);
                    const matches = [...saved.receipts.entries()]
                      .filter(([, r]) => r && r.outcome === 'accepted' && r.op === 'submit' && r.turn === state.turn && !r.follow);
                    if (matches.length === 1) proof = { submit_id: matches[0][0], turn_id: state.turn };
                  }
                } catch {}
              }
            } else if (agent.turn_active && !this.typing.isActive(agent)) {
              if (agent.lead_input?.enrolled) {
                let physical;
                try { physical = this.legacySubmitPane(agent); } catch {}
                const li = agent.lead_input;
                const matches = Object.values(li.receipts || {}).filter(r => r && r.disposition === 'accepted' && r.turn_state === 'active' && !r.terminal_transferred && r.turn_id && r.turn_id === li.active_turn_id && r.session_instance === binding.session_instance && r.pane_generation === binding.pane_generation);
                if (physical && matches.length === 1 && !agent.typing_takeover) proof = { submit_id: matches[0].id, turn_id: matches[0].turn_id };
              } else {
                const saved = agent.memory_active_submit;
                let physical;
                try { physical = this.legacySubmitPane(agent); } catch {}
                if (saved && saved.turn_end_seq === (agent.turn_end_seq || 0) && saved.session_instance === binding.session_instance && saved.pane_generation === binding.pane_generation && saved.takeover === JSON.stringify(agent.typing_takeover ?? null) && physical && physical.target === saved.physical.target && physical.server === saved.physical.server) proof = { submit_id: saved.submit_id, turn_end_seq: saved.turn_end_seq, forwarded_turn_end_seq: saved.forwarded_turn_end_seq };
              }
            }
            if (proof) input._memory_turn = { ...proof, ...binding, session: agent.name, active: true };
          }
        }
        let relayedInput = input;
        if (url.pathname === '/v1/agent/project-lead' && ['follow', 'unfollow'].includes(input?.action)) {
          const explicitOp = (typeof input?.operation_id === 'string' && input.operation_id.trim())
            ? input.operation_id.trim()
            : ((typeof input?.operation === 'string' && input.operation.trim()) ? input.operation.trim() : '');
          relayedInput = { ...input, operation_id: explicitOp || crypto.randomUUID() };
        }
        try { relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${relayPath}`, 'POST', { [HUB_HEADER]: await this.secret() }, { ...relayedInput, calling_session: agent.name }, 120000); }
        catch { return send(response, 503, { error: 'hub unavailable' }); }
        if (relay.status >= 502 && relay.status <= 504) return send(response, 503, { error: 'hub unavailable' });
        response.writeHead(url.pathname === '/v1/agent/board' ? relay.status : (relay.status >= 200 && relay.status < 300 ? 200 : relay.status), { 'content-type': 'application/json; charset=utf-8' });
        return response.end(relay.body);
      }
      if (request.method === 'POST' && ['/v1/agent/session', '/v1/agent/round'].includes(url.pathname)) {
        const ingressDeadline = Date.now() + this.retryWindow;
        const agent = await this.authorize(request, 'agent');
        if (url.pathname === '/v1/agent/round' && (agent.role !== 'lead' || agent.assistant || agent.project_lead)) throw Object.assign(new Error('only a thread lead may do that'), { status: 403 });
        const rawDeadline = request.headers['x-wheelchair-launch-deadline'];
        const deadline = Math.min(ingressDeadline, typeof rawDeadline === 'string' && /^\d{1,16}$/.test(rawDeadline) ? Number(rawDeadline) : Infinity);
        const bodyTimer = rawDeadline === undefined ? null : setTimeout(() => request.destroy(), Math.max(0, deadline - Date.now()));
        let input;
        try { input = await bodyOf(request); } finally { if (bodyTimer) clearTimeout(bodyTimer); }
        if (planning.isPlanning(agent) && input?.action !== 'list') throw Object.assign(new Error("a planning drafter can't start or stop sessions"), { status: 403 });
        if (agent.project_lead) {
          const fence = await leadInput.followUpdateFenceMode(this.sessions[agent.name], { service: this, adapters, defaultAccount });
          if (fence.mode !== 'none' && input?.action !== 'list') {
            throw Object.assign(new Error('cannot start or stop helpers during a follow-update turn'), { status: 403 });
          }
        }
        const controller = new AbortController();
        const closed = () => { if (!response.writableEnded) controller.abort(); };
        response.on('close', closed);
        try {
          const result = await this.forwardSession(agent, input, { deadline, signal: controller.signal, route: url.pathname.endsWith('/round') ? 'round' : 'session' });
          if (response.destroyed) return;
          return send(response, 200, result);
        } finally { response.off('close', closed); }
      }
      throw Object.assign(new Error('not found'), { status: 404 });
    } catch (error) {
      if (!response.destroyed && !response.headersSent) {
        send(response, error.status || 500, {
          ...(error.handoff ? { result: 'failed' } : {}),
          ...(error.refused ? { refused: true } : {}),
          ...(error.no_effect ? { no_effect: true } : {}),
          ...(error.reason ? { reason: error.reason } : {}),
          ...(error.guidance ? { guidance: error.guidance } : {}),
          ...(error.disposition ? { disposition: error.disposition } : {}),
          ...(['typing_paused', 'typing_draft', 'native_role_pending'].includes(error.code) ? { code: error.code } : {}),
          ...(['base_missing', 'unreachable'].includes(error.code) ? { code: error.code, branch: error.branch, ...(error.alias ? { alias: error.alias } : {}) } : {}),
          error: error.message || String(error),
        });
      }
    }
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

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2));
  new MachineService(options).listen().catch(error => { process.stderr.write(`machine: ${error.message}\n`); process.exitCode = 1; });
}
module.exports = { MachineService, command, commandAsync, DEFAULT_STATE, normalizeGithubOrigin };
