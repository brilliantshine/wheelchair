'use strict';
const { matches, idOnly } = require('./thread-branch');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

function readProcStart(pid) {
  try {
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] || null;
    }
    const result = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' });
    return result.status === 0 ? result.stdout.trim() || null : null;
  } catch { return null; }
}

function wayPaths(stderr, code) {
  const lines = Buffer.isBuffer(stderr) ? stderr.toString() : String(stderr || '');
  const errors = lines.split('\n').filter(line => /^error:/.test(line));
  const paths = [];
  const allLines = lines.split('\n');
  for (let i = 0; i < allLines.length; i++) {
    if (!/^error:.*:$/.test(allLines[i])) continue;
    for (let j = i + 1; j < allLines.length && /^\s+\S/.test(allLines[j]); j++) paths.push(allLines[j].trim());
  }
  if (paths.length) {
    const shown = paths.slice(0, 50);
    if (paths.length > 50) shown.push(`and ${paths.length - 50} more`);
    return `These files in your copy are in the way: ${shown.join(', ')}`;
  }
  if (code === 'killed') return 'Git took too long.';
  const first = lines.split('\n').find(line => /^(?:error|fatal):/.test(line))?.replace(/^(?:error|fatal):\s*/, '');
  return first ? `Git did not switch your copy: ${first}` : 'Git did not switch your copy.';
}

class TryService {
  constructor({ stateDir, root, projects, switchTimeout = 900000, scanTimeout = 300000, metadataTimeout = 4000, killGrace = 10000, requestBudget = 4000, gitExecutable = 'git' }) { this.stateDir = stateDir; this.root = root; this.projects = projects; this.locks = new Map(); this.switchTimeout = switchTimeout; this.scanTimeout = scanTimeout; this.metadataTimeout = metadataTimeout; this.killGrace = killGrace; this.requestBudget = requestBudget; this.terminating = new Set(); this.gitExecutable = gitExecutable; }
  groupAlive(proc) {
    if (!Number.isInteger(proc?.pgid) || proc.pgid <= 0 || !proc.pgid_start) return false;
    try { process.kill(-proc.pgid, 0); } catch (error) { if (error.code === 'ESRCH') return false; }
    const start = readProcStart(proc.pgid);
    return start ? start === proc.pgid_start : Date.now() - (proc.started_at || 0) <= 2 * this.switchTimeout;
  }
  activeOrphan(record) { return this.groupAlive(record.pending) ? record.pending : this.groupAlive(record.clearing) ? record.clearing : null; }
  terminateOrphan(folder, orphan) {
    if (Date.now() - (orphan.started_at || 0) <= this.switchTimeout || this.terminating.has(folder)) return;
    this.terminating.add(folder);
    (async () => {
      const signal = sig => { if (this.groupAlive(orphan)) try { process.kill(-orphan.pgid, sig); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
      const wait = async ms => { const end = Date.now() + ms; while (this.groupAlive(orphan) && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50)); };
      signal('SIGTERM'); await wait(this.killGrace); signal('SIGKILL'); await wait(this.killGrace);
    })().catch(error => console.error('orphan termination failed:', error)).finally(() => this.terminating.delete(folder));
  }
  lightweightStatus(record, overrides = {}) {
    return { state: 'none', head: null, version: record.version, active_thread_id: record.active?.thread_id || null, active_commit: record.active?.commit || null, target_available: false, nothing_new: false, newest: false, refused: null, unrecoverable: !!record.pending?.unrecoverable, earlier_branch: null, files: [], files_count: 0, index_lock: null, last: record.last || null, kept: record.kept || [], ...overrides };
  }
  lockState(folder) { if (!this.locks.has(folder)) this.locks.set(folder, { held: false, generation: 0 }); return this.locks.get(folder); }
  acquire(folder) { const lock = this.lockState(folder); if (lock.held) return false; lock.held = true; lock.generation++; return true; }
  release(folder) { const lock = this.lockState(folder); lock.held = false; lock.generation++; }
  folder(project) { return fs.realpathSync(project); }
  hash(folder) { return crypto.createHash('sha256').update(folder).digest('hex'); }
  recordPath(folder) { return path.join(this.stateDir, 'tries', `${this.hash(folder)}.json`); }
  protectedPath(folder) { return this.recordPath(folder).replace(/\.json$/, '.protected'); }
  async read(folder) {
    try { return JSON.parse(await fsp.readFile(this.recordPath(folder), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return { folder, identity: null, version: null, active: null, pending: null, last: null, kept: [] }; throw error; }
  }
  async write(folder, record) {
    const file = this.recordPath(folder); await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    record.version = crypto.randomBytes(16).toString('hex');
    const temp = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
    await fsp.writeFile(temp, JSON.stringify(record), { mode: 0o600 }); await fsp.rename(temp, file);
  }
  git(folder, args, timeout = this.metadataTimeout) {
    return new Promise(resolve => {
      const child = spawn(this.gitExecutable, ['-C', folder, ...args], { detached: true, env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '', finished = false;
      const finish = (status, error, signal) => { if (finished) return; finished = true; clearTimeout(timer); resolve({ status, stdout, stderr, error, signal }); };
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
      const timer = setTimeout(() => { if (child.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } } finish(1, Object.assign(new Error('Git metadata timed out.'), { code: 'ETIMEDOUT' })); }, timeout);
      child.on('error', error => finish(1, error)); child.on('close', (code, signal) => finish(code ?? 1, null, signal));
    });
  }
  runGit(folder, args, timeout, onSpawn) {
    return new Promise(resolve => {
      const child = spawn(this.gitExecutable, ['-C', folder, ...args], { detached: true, env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'] });
      if (child.pid && onSpawn) onSpawn(child.pid);
      let stdout = Buffer.alloc(0), stderr = Buffer.alloc(0), killed = false, code = null, exitSignal = null, closed = false, failed = null;
      child.stdout.on('data', b => { stdout = Buffer.concat([stdout, b]); });
      child.stderr.on('data', b => { stderr = Buffer.concat([stderr, b]); });
      const signal = sig => { if (!child.pid) return; try { process.kill(-child.pid, sig); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
      const groupAlive = () => { if (!child.pid) return false; try { process.kill(-child.pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; } };
      let deadline = setTimeout(() => { killed = true; signal('SIGTERM'); killer = setTimeout(() => signal('SIGKILL'), this.killGrace); }, timeout);
      let killer;
      const finish = () => {
        if (!closed) return;
        if (groupAlive()) { setTimeout(finish, 25); return; }
        clearTimeout(deadline); clearTimeout(killer);
        resolve({ code: killed ? 'killed' : code, killed, signal: exitSignal, stdout, stderr, error: failed });
      };
      child.on('error', error => {
        failed = error;
        if (!child.pid) { clearTimeout(deadline); clearTimeout(killer); resolve({ code: 1, stdout, stderr, error }); }
      });
      child.on('close', (value, signal) => { code = value; exitSignal = signal; closed = true; finish(); });
    });
  }
  async runSwitch(folder, record, switchArgs) {
    for (const key of ['exit', 'unlink_warning', 'pgid', 'pgid_start', 'started_at']) delete record.pending[key];
    await this.write(folder, record);
    let spawned = Promise.resolve();
    const result = await this.runGit(folder, ['-c', 'submodule.recurse=false', 'switch', '--no-guess', '--no-overwrite-ignore', '--no-recurse-submodules', ...switchArgs], this.switchTimeout, pid => {
      record.pending.pgid = pid; record.pending.pgid_start = readProcStart(pid); record.pending.started_at = Date.now();
      spawned = this.write(folder, record);
    });
    await spawned;
    const exit = result.killed || result.code === null || result.signal ? 'killed' : result.code;
    const unlinkWarning = /^warning: unable to (?:unlink|rmdir) '/m.test(result.stderr?.toString() || '');
    record.pending.exit = exit;
    if (unlinkWarning) record.pending.unlink_warning = true;
    delete record.pending.pgid; delete record.pending.pgid_start;
    await this.write(folder, record);
    return { result, exit, unlinkWarning };
  }
  async resolveBranch(folder, branch, remaining = () => this.metadataTimeout) {
    const exists = await this.git(folder, ['show-ref', '--verify', '--quiet', branch], remaining());
    if (!exists.error && !exists.signal && exists.status === 1) return { reason: 'Your earlier branch no longer exists.', missing: true };
    if (exists.error || exists.signal || exists.status !== 0) return { reason: 'Git could not check your earlier branch.', timedOut: exists.error?.code === 'ETIMEDOUT' };
    const tip = await this.git(folder, ['rev-parse', '--verify', '--quiet', `${branch}^{commit}`], remaining());
    if (tip.error || tip.signal || tip.status !== 0) return { reason: 'Git could not check your earlier branch.', timedOut: tip.error?.code === 'ETIMEDOUT' };
    return { target: tip.stdout.trim() };
  }
  async scan(folder) {
    const result = await this.runGit(folder, ['--no-optional-locks', 'status', '--porcelain=v2', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=none'], this.scanTimeout);
    if (result.code !== 0) throw new Error(result.code === 'killed' ? 'Git took too long to check your copy.' : (result.stderr.toString().trim().split('\n').pop() || 'Git could not check your copy.'));
    const fields = result.stdout.toString('utf8').split('\0'); const entries = [];
    for (let i = 0; i < fields.length; i++) {
      const line = fields[i]; if (!line) continue;
      const kind = line[0]; let file, submodule = false;
      if (kind === '?' || kind === '!') file = line.slice(2);
      else { const n = kind === '1' ? 8 : kind === '2' ? 9 : kind === 'u' ? 10 : 0; if (!n) continue;
        let at = 0; for (let j = 0; j < n; j++) at = line.indexOf(' ', at) + 1;
        file = line.slice(at); submodule = line.split(' ')[2]?.startsWith('S') || false;
        if (kind === '2') i++;
      }
      entries.push({ kind, path: file, untracked: kind === '?', submodule });
    }
    return entries;
  }
  async filtered(folder, entries) {
    const protectedPaths = new Set((await fsp.readFile(this.protectedPath(folder)).catch(error => { if (error.code === 'ENOENT') return Buffer.alloc(0); throw error; })).toString().split('\0'));
    return entries.filter(entry => !entry.untracked || !protectedPaths.has(entry.path));
  }
  async head(folder, timeout = this.metadataTimeout) {
    const [sha, branch] = await Promise.all([
      this.git(folder, ['rev-parse', '--verify', 'HEAD'], timeout),
      this.git(folder, ['symbolic-ref', 'HEAD'], timeout)
    ]);
    if (sha.status !== 0 || sha.error || sha.signal) return null;
    if (branch.status === 0 && !branch.error && !branch.signal) return { branch: branch.stdout.trim(), sha: sha.stdout.trim() };
    if (!branch.error && !branch.signal && (branch.status === 1 || branch.status === 128) && /not a symbolic ref/i.test(branch.stderr)) return { branch: null, sha: sha.stdout.trim() };
    return null;
  }
  sameHead(a, b) { return !!a && !!b && a.branch === b.branch && a.sha === b.sha; }
  judgeOutcome(from, to, head, entries, exit, stderr, unlinkWarning) {
    if (!entries) return { outcome: 'scan-failed', reason: 'Git could not check your copy after switching.' };
    const target = this.sameHead(head, to), source = this.sameHead(head, from), clean = entries.length === 0;
    const message = (stderr?.toString() || '').trim().split('\n').filter(Boolean).pop();
    if (target && unlinkWarning) return { outcome: 'half-switched', reason: 'Git could not remove an old file while switching.', ...this.listFields(entries) };
    if (target && clean && exit === 0) return { outcome: 'success' };
    if (target && clean) return { outcome: 'warning', reason: exit === 'killed' ? 'git took too long' : exit === 'unknown' ? 'The switch was interrupted after reaching the target.' : message };
    if (target && exit === 0) return { outcome: 'warning', reason: 'These files have changes after switching.', ...this.listFields(entries) };
    if ((target || source) && !clean) return { outcome: 'half-switched', ...this.listFields(entries) };
    if (source) return { outcome: 'nothing-moved', reason: exit === 'killed' ? 'git took too long' : exit === 'unknown' ? 'An earlier switch was interrupted before moving.' : wayPaths(stderr, exit) };
    return { outcome: 'unexpected' };
  }
  async identity(folder, timeout = this.metadataTimeout) {
    const common = await this.git(folder, ['rev-parse', '--git-common-dir'], timeout);
    if (common.error?.code === 'ETIMEDOUT') return { timedOut: true };
    if (common.status !== 0) return null;
    try { return { folder, common_dir: fs.realpathSync(path.resolve(folder, common.stdout.trim())) }; } catch { return null; }
  }
  sameIdentity(a, b) { return !!a && !!b && a.folder === b.folder && a.common_dir === b.common_dir; }
  async writeProtected(folder, paths) {
    const file = this.protectedPath(folder); await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
    await fsp.writeFile(temp, paths, { mode: 0o600 }); await fsp.rename(temp, file);
  }
  async gitDir(folder, timeout = this.metadataTimeout) {
    const result = await this.git(folder, ['rev-parse', '--absolute-git-dir'], timeout); return result.status === 0 ? result.stdout.trim() : null;
  }
  async folderCheck(folder, record, timeout = this.metadataTimeout) {
    const [top, bare, dirResult, unmerged, identity] = await Promise.all([
      this.git(folder, ['rev-parse', '--show-toplevel'], timeout), this.git(folder, ['rev-parse', '--is-bare-repository'], timeout),
      this.git(folder, ['rev-parse', '--absolute-git-dir'], timeout), this.git(folder, ['ls-files', '-u'], timeout),
      record.active || record.pending ? this.identity(folder, timeout) : null
    ]);
    if ([top, bare, dirResult, unmerged].some(result => result.error?.code === 'ETIMEDOUT') || identity?.timedOut) return 'Git did not answer in time. Try again.';
    if (top.status !== 0 || bare.stdout.trim() !== 'false' || (() => { try { return fs.realpathSync(top.stdout.trim()) !== folder; } catch { return true; } })()) return 'This folder is not the top level of a git working tree.';
    const beneath = (child, parent) => child === parent || child.startsWith(parent + path.sep);
    let worktrees = path.resolve(this.stateDir, 'worktrees');
    try { worktrees = fs.realpathSync(worktrees); } catch { /* directory may not exist yet */ }
    if (beneath(folder, worktrees)) return "This folder is an agent's copy.";
    let root = this.root; try { root = fs.realpathSync(root); } catch { /* root may be absent in tests */ }
    if (beneath(root, folder)) return 'This folder runs wheelchair itself; switching it would swap the running app for untested code.';
    const dir = dirResult.status === 0 ? dirResult.stdout.trim() : null;
    if (!dir || ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'sequencer'].some(name => fs.existsSync(path.join(dir, name)))) return 'Git has an operation in progress. Finish it at your computer first.';
    if (unmerged.stdout.trim()) return 'Git has an operation in progress. Finish it at your computer first.';
    if (record.active || record.pending) {
      if (!this.sameIdentity(record.identity, identity)) return 'This folder is no longer the copy that was switched';
    }
    return null;
  }
  async resolveRef(folder, ref, timeout = this.metadataTimeout) { const result = await this.git(folder, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], timeout); return result.status === 0 ? result.stdout.trim() : null; }
  async indexLock(folder, timeout = this.metadataTimeout) { const dir = await this.gitDir(folder, timeout); const file = dir && path.join(dir, 'index.lock'); return file && fs.existsSync(file) ? file : null; }
  async gitlinkChanged(folder, from, to) {
    const result = await this.runGit(folder, ['diff', '--raw', '--no-renames', '--ignore-submodules=none', from, to], this.scanTimeout);
    if (result.code !== 0) throw new Error('Git could not compare the commits.');
    return result.stdout.toString().split('\n').some(line => /^:160000 |^:[0-7]{6} 160000 /.test(line));
  }
  async handle(input) {
    const deadline = Date.now() + this.requestBudget, remaining = () => Math.max(1, Math.min(this.metadataTimeout, deadline - Date.now()));
    const invalid = message => { throw Object.assign(new Error(message), { status: 422 }); };
    if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Invalid request.');
    if (input.multi_repo || (typeof input.project === 'string' && input.project.startsWith('multi:'))) invalid('Try is not supported for multi-repo threads yet');
    if (!['status', 'try', 'back', 'dismiss', 'recover', 'forget'].includes(input.action)) invalid('Invalid action.');
    if (typeof input.thread_id !== 'string' || !/^[0-9a-f]{12}$/.test(input.thread_id)) invalid('Invalid thread ID.');
    if (input.branch !== undefined && !matches(input.branch, input.thread_id)) invalid('Invalid branch.');
    if (typeof input.project !== 'string' || !path.isAbsolute(input.project)) invalid('Invalid project.');
    const checked = await this.projects(new URLSearchParams({ check: input.project }));
    if (!checked.checked.ok) invalid('Invalid project.');
    if (['back', 'dismiss', 'recover', 'forget'].includes(input.action) && (typeof input.version !== 'string' || !input.version)) invalid('Version is required.');
    if (input.action === 'forget' ? typeof input.kept !== 'string' || !input.kept : Object.hasOwn(input, 'kept')) invalid('Invalid kept ref.');
    const folder = this.folder(input.project);
    if (input.action === 'status') return this.status(input, folder, deadline);
    if (!this.acquire(folder)) return { accepted: false, reason: 'A switch is already running', status: this.lightweightStatus(await this.read(folder), { state: 'busy', busy: true }) };
    let retained = false;
    try {
      const record = await this.read(folder);
      if (input.action !== 'try' && input.version !== record.version) { this.release(folder); retained = true; return { accepted: false, reason: 'Your copy changed since this page loaded', status: this.lightweightStatus(record) }; }
      const orphan = this.activeOrphan(record);
      if (orphan) { this.terminateOrphan(folder, orphan); this.release(folder); retained = true; return { accepted: false, reason: 'A switch is already running', status: this.lightweightStatus(record, { state: 'busy', busy: true }) }; }
      if (input.action === 'forget') {
        const entry = (record.kept || []).find(item => item.ref === input.kept);
        let reason = null, timedOut = false;
        if (!entry) reason = 'That kept entry no longer exists.';
        else if (!entry.old_identity && record.identity) {
          const id = await this.identity(folder, remaining());
          if (id?.timedOut) { timedOut = true; reason = 'Git did not answer in time. Try again.'; }
          else if (!this.sameIdentity(record.identity, id)) reason = 'This folder is no longer the copy that was switched';
        }
        if (!reason && !entry.old_identity) {
          const del = await this.git(folder, ['update-ref', '-d', entry.ref], remaining());
          if (del.error?.code === 'ETIMEDOUT') { timedOut = true; reason = 'Git did not answer in time. Try again.'; }
          else if (del.status !== 0) reason = 'Git could not delete the kept pin.';
        }
        if (!reason) { record.kept = record.kept.filter(item => item.ref !== input.kept); if (record.last?.backed_up?.ref === input.kept) delete record.last.backed_up; await this.write(folder, record); }
        this.release(folder); retained = true;
        const status = timedOut ? this.lightweightStatus(record, { state: 'error', refused: reason }) : await this.status(input, folder, deadline);
        return reason ? { accepted: false, reason, status } : { ok: true, status };
      }
      if (input.action === 'dismiss') {
        const reason = await this.dismiss(folder, record, deadline);
        this.release(folder); retained = true;
        const error = reason === 'Git could not read the current commit.' || reason === 'Git did not answer in time. Try again.';
        const status = error ? this.lightweightStatus(record, { state: 'error', refused: reason }) : await this.status(input, folder, deadline);
        return reason ? { accepted: false, reason, status } : { ok: true, status };
      }
      const [head, check, lock, tryTarget] = await Promise.all([
        this.head(folder, remaining()), this.folderCheck(folder, record, remaining()), this.indexLock(folder, remaining()),
        input.action === 'try' ? this.git(folder, ['rev-parse', '--verify', '--quiet', `refs/heads/${input.branch === undefined ? idOnly(input.thread_id) : input.branch}^{commit}`], remaining()) : null
      ]);
      let reason = check;
      if (!reason && input.action === 'recover' && !record.pending) reason = 'There is no interrupted switch to finish.';
      if (!reason && input.action === 'recover' && record.pending.unrecoverable) reason = 'Check your copy at your computer, then press Done.';
      if (!reason && input.action !== 'recover' && record.pending) reason = record.pending.half ? 'A switch stopped partway. Press Finish or Done first.' : 'An earlier switch was interrupted. Press Finish or Done first.';
      if (!reason && lock) reason = `Git may still be running in this folder: ${lock}`;
      if (!reason && !head) reason = 'Git could not read the current commit.';
      if (!reason && input.action === 'recover' && ![record.pending.from, record.pending.mid, record.pending.to].some(point => this.sameHead(head, point))) reason = 'Your copy is in an unexpected state. Check it at your computer, then press Done.';
      if (!reason && input.action !== 'recover' && record.active && head?.branch) reason = 'You switched your copy by hand. Dismiss first.';
      let metadataTimedOut = tryTarget?.error?.code === 'ETIMEDOUT';
      let target = tryTarget?.status === 0 ? tryTarget.stdout.trim() : null;
      if (metadataTimedOut && !reason) reason = 'Git did not answer in time. Try again.';
      if (input.action === 'try') {
        if (!reason && !target) reason = 'This thread has no branch in this folder.';
        if (!reason && record.active?.thread_id === input.thread_id && head?.sha === record.active.commit && target === record.active.commit) reason = 'Already showing the newest';
      } else if (input.action === 'back' && !reason && !record.active) reason = 'There is no trial to switch back from.';
      else if (input.action === 'back' && !reason) {
        const point = record.active.return_point;
        const resolved = point.branch ? await this.resolveBranch(folder, point.branch, remaining) : { target: point.sha };
        target = resolved.target; metadataTimedOut = !!resolved.timedOut;
        if (!target) reason = resolved.reason || 'Your earlier branch no longer exists.';
        if (!reason && point.branch) {
          const worktrees = await this.git(folder, ['worktree', 'list', '--porcelain'], remaining());
          if (worktrees.error?.code === 'ETIMEDOUT') metadataTimedOut = true;
          if (worktrees.status !== 0) reason = 'Git could not check your earlier branch.';
          else if (worktrees.stdout.split('\n\n').some(block => block.split('\n').includes(`branch ${point.branch}`))) reason = 'Your earlier branch is checked out in another worktree.';
        }
      }
      if (reason) {
        this.release(folder); retained = true;
        const error = !head || metadataTimedOut || reason === 'Git did not answer in time. Try again.';
        return { accepted: false, reason, status: error ? this.lightweightStatus(record, { state: 'error', refused: reason }) : await this.status(input, folder, deadline) };
      }
      const status = this.lightweightStatus(record, { state: 'busy', busy: true, target_available: !!target });
      retained = true;
      setImmediate(() => (input.action === 'try' ? this.performTry(input, folder, record, head, target) : input.action === 'back' ? this.performBack(input, folder, record, head, target) : this.performRecover(input, folder, record)).catch(error => console.error('try failed:', error)).finally(() => this.release(folder)));
      return { accepted: true, status };
    } finally { if (!retained) this.release(folder); }
  }
  listFields(entries) { const files = entries.map(entry => entry.path); return { files: files.slice(0, 50), files_count: files.length }; }
  async restoreBlob(folder, file, saved) {
    const abs = path.join(folder, file);
    if (saved.mode === '120000') {
      const target = await new Promise((resolve, reject) => {
        const child = spawn(this.gitExecutable, ['-C', folder, 'cat-file', 'blob', saved.sha], { env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'] });
        const chunks = []; child.stdout.on('data', b => chunks.push(b)); child.on('error', reject);
        child.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error('Git could not read backup blob.')));
      });
      try { await fsp.symlink(target, abs); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      return;
    }
    let handle;
    try { handle = await fsp.open(abs, 'wx', saved.mode === '100755' ? 0o755 : 0o644); }
    catch (error) { if (error.code === 'EEXIST') return; throw error; }
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(this.gitExecutable, ['-C', folder, 'cat-file', 'blob', saved.sha], { env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', handle.fd, 'ignore'] });
        child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error('Git could not read backup blob.')));
      });
    } finally { await handle.close(); }
  }
  async backupAndClear(folder, record, threadId, protectedSet, label, expectedHead) {
    const moved = () => ({ outcome: 'refused', reason: 'Your copy moved while backing up files.' });
    const safe = entries => ({ outcome: 'refused', reason: "These changes can't be backed up safely", ...this.listFields(entries) });
    const checkHead = async () => this.sameHead(await this.head(folder), expectedHead);
    const command = (args, env = {}, input = null) => new Promise((resolve, reject) => {
      const child = spawn(this.gitExecutable, ['-C', folder, ...args], { env: { ...process.env, LC_ALL: 'C', ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
      const out = [], err = []; child.stdout.on('data', b => out.push(b)); child.stderr.on('data', b => err.push(b));
      child.on('error', reject); child.on('close', code => code === 0 ? resolve(Buffer.concat(out).toString()) : reject(new Error(Buffer.concat(err).toString().trim() || 'Git could not back up your changes.')));
      child.stdin.end(input);
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      const entries = (await this.scan(folder)).filter(e => !e.untracked || !protectedSet.has(e.path));
      if (!entries.length) return { backedUp: null };
      const paths = [...new Set(entries.map(e => e.path))].sort();
      if (entries.some(e => e.submodule || e.kind === 'u') || (await this.git(folder, ['ls-files', '-u'])).stdout) return safe(entries);
      for (const file of paths) {
        const parts = file.split('/');
        for (let i = 1; i < parts.length; i++) {
          try { const stat = await fsp.lstat(path.join(folder, ...parts.slice(0, i))); if (!stat.isDirectory() || stat.isSymbolicLink()) return safe(entries); }
          catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
        try { if ((await fsp.lstat(path.join(folder, file))).isDirectory()) return safe(entries); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      if (!await checkHead()) return moved();
      await fsp.mkdir(path.join(this.stateDir, 'tries'), { recursive: true, mode: 0o700 });
      const tmp = await fsp.mkdtemp(path.join(this.stateDir, 'tries', 'backup-'));
      try {
        const dir = await this.gitDir(folder), realIndex = path.join(dir, 'index');
        const index = path.join(tmp, 'index-copy'), work = path.join(tmp, 'work-index'), verify = path.join(tmp, 'index-verify');
        const copyIndex = async target => { try { await fsp.copyFile(realIndex, target); } catch (error) { if (error.code !== 'ENOENT') throw error; await command(['read-tree', '--empty'], { GIT_INDEX_FILE: target }); } };
        await copyIndex(index);
        const indexEnv = { GIT_INDEX_FILE: index }, workEnv = { GIT_INDEX_FILE: work };
        const configuredName = (await this.git(folder, ['config', '--get', 'user.name'])).stdout?.trim();
        const configuredEmail = (await this.git(folder, ['config', '--get', 'user.email'])).stdout?.trim();
        const identity = { GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || configuredName || 'wheelchair', GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || configuredEmail || 'wheelchair@localhost', GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || configuredName || 'wheelchair', GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || configuredEmail || 'wheelchair@localhost' };
        const indexTree = (await command(['write-tree'], indexEnv)).trim();
        const indexCommit = (await command(['commit-tree', indexTree, '-p', 'HEAD', '-m', 'wheelchair backup index'], identity)).trim();
        await command(['read-tree', 'HEAD'], workEnv);
        const inspect = async file => {
          const abs = path.join(folder, file); let stat;
          try { stat = await fsp.lstat(abs); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
          if (stat.isSymbolicLink()) return { mode: '120000', sha: (await command(['hash-object', '-w', '--no-filters', '--stdin'], {}, await fsp.readlink(abs, { encoding: 'buffer' }))).trim() };
          if (stat.isFile()) return { mode: stat.mode & 0o111 ? '100755' : '100644', sha: (await command(['hash-object', '-w', '--no-filters', '--', abs])).trim() };
          return { unsafe: true };
        };
        const snapshots = new Map();
        for (const file of paths) {
          const item = await inspect(file); if (item?.unsafe) return safe(entries); snapshots.set(file, item);
          if (!item) await command(['update-index', '--force-remove', '--', file], workEnv);
          else await command(['update-index', '--add', '--cacheinfo', `${item.mode},${item.sha},${file}`], workEnv);
        }
        const tree = (await command(['write-tree'], workEnv)).trim();
        const backup = (await command(['commit-tree', tree, '-p', 'HEAD', '-p', indexCommit, '-m', `wheelchair backup: ${label}`], identity)).trim();
        const indexEntries = new Map();
        for (const file of paths) indexEntries.set(file, await command(['ls-files', '-s', '-z', '--', `:(literal)${file}`], indexEnv));
        const headFiles = new Set((await command(['ls-tree', '-r', '-z', '--name-only', 'HEAD'])).split('\0'));
        if (!await checkHead()) return moved();
        let matches = true;
        for (const file of paths) if (JSON.stringify(await inspect(file)) !== JSON.stringify(snapshots.get(file))) matches = false;
        await copyIndex(verify);
        if ((await command(['write-tree'], { GIT_INDEX_FILE: verify })).trim() !== indexTree) matches = false;
        if (!matches) continue;
        const prevKept = [...(record.kept || [])].reverse().find(e => !e.old_identity && e.ref?.startsWith('refs/wheelchair/backup/'));
        let keptEntry = null;
        if (prevKept) {
          const [prevBase, prevTree, prevIndex] = await Promise.all(['^1', '^{tree}', '^2^{tree}'].map(s => this.git(folder, ['rev-parse', '--verify', '--quiet', `${prevKept.ref}${s}`]).then(r => r.stdout.trim())));
          if (prevBase === expectedHead.sha && prevTree === tree && prevIndex === indexTree)
            keptEntry = prevKept;
        }
        if (!keptEntry) {
          const ref = `refs/wheelchair/backup/${this.hash(folder).slice(0, 16)}/${crypto.randomBytes(4).toString('hex')}`;
          await command(['update-ref', ref, backup]);
          keptEntry = { ref, label, thread_id: threadId, files: paths.slice(0, 50), files_count: paths.length, at: new Date().toISOString() };
          record.kept.push(keptEntry); await this.write(folder, record);
        }
        let restoreFailed = false;
        for (const file of paths) {
          if (!await checkHead()) return { ...moved(), backedUp: keptEntry };
          if (JSON.stringify(await inspect(file)) !== JSON.stringify(snapshots.get(file))) continue;
          if (await command(['ls-files', '-s', '-z', '--', `:(literal)${file}`]) !== indexEntries.get(file)) continue;
          if (!await checkHead()) return { ...moved(), backedUp: keptEntry };
          if (headFiles.has(file) || indexEntries.get(file)) {
            const saved = snapshots.get(file);
            let spawned = Promise.resolve();
            const args = headFiles.has(file) ? ['restore', '--source=HEAD', '--staged', '--worktree', '--', `:(literal)${file}`] : ['rm', '-f', '--', `:(literal)${file}`];
            const result = await this.runGit(folder, args, this.switchTimeout, pid => { record.clearing = { pgid: pid, pgid_start: readProcStart(pid), started_at: Date.now() }; spawned = this.write(folder, record); });
            await spawned; record.clearing = null; await this.write(folder, record);
            if (result.code !== 0) {
              restoreFailed = true;
              if (saved) await this.restoreBlob(folder, file, saved);
            }
          } else await fsp.unlink(path.join(folder, file)).catch(error => { if (error.code !== 'ENOENT') throw error; });
        }
        const remaining = (await this.scan(folder)).filter(e => !e.untracked || !protectedSet.has(e.path));
        if (remaining.length || restoreFailed) return { outcome: 'refused', backedUp: keptEntry, restoreFailed, remaining, reason: restoreFailed ? 'Git could not restore some files (for example, a broken Git filter).' : 'Some files changed while clearing and were left alone.', ...this.listFields(remaining) };
        return { backedUp: keptEntry };
      } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
    }
    return { outcome: 'refused', reason: 'Your copy keeps changing; close the app using it and try again' };
  }
  async performTry(input, folder, record, from, target) {
    const last = { op: 'try', thread_id: input.thread_id, at: new Date().toISOString(), outcome: 'refused', reason: 'Git could not switch your copy.' };
    let pendingWritten = false;
    try {
      const before = await this.scan(folder), clean = await this.filtered(folder, before), first = !record.active;
      if (before.some(e => e.submodule) || await this.gitlinkChanged(folder, from.sha, target)) throw new Error("This thread changes a submodule, which isn't supported.");
      if (first && clean.length) { Object.assign(last, this.listFields(clean)); throw new Error('These files have changes. Commit, undo or delete them at your computer, then press again.'); }
      if (first) {
        const ignored = await this.runGit(folder, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard'], this.scanTimeout);
        if (ignored.code !== 0) throw new Error('Git could not list ignored files.');
        await this.writeProtected(folder, ignored.stdout); record.identity = await this.identity(folder);
      }
      if (record.active && !from.branch && from.sha !== record.active.commit) await this.keepMoved(folder, record, from);
      if (!first) {
        const protectedSet = new Set((await fsp.readFile(this.protectedPath(folder)).catch(() => Buffer.alloc(0))).toString().split('\0'));
        const backup = await this.backupAndClear(folder, record, record.active.thread_id, protectedSet, `changes while trying thread ${record.active.thread_id}`, from);
        if (backup.backedUp) last.backed_up = this.backupSummary(backup.backedUp);
        if (backup.outcome) { Object.assign(last, { outcome: backup.outcome, reason: backup.reason, files: backup.files, files_count: backup.files_count }); return; }
      }
      const to = { branch: null, sha: target };
      const returnRef = first ? `refs/wheelchair/return/${this.hash(folder).slice(0, 16)}/${crypto.randomBytes(4).toString('hex')}` : null;
      if (first && (await this.git(folder, ['update-ref', returnRef, from.sha])).status !== 0) throw new Error('Git could not remember your earlier commit.');
      if (this.sameHead(from, to)) {
        record.active = first ? { thread_id: input.thread_id, commit: target, return_point: from, return_ref: returnRef } : { ...record.active, thread_id: input.thread_id, commit: target };
        Object.assign(last, { outcome: 'success', reason: 'Your copy is showing this thread.' }); return;
      }
      record.pending = { op: 'try', first, thread_id: input.thread_id, from, to, ...(first ? { return_point: from, return_ref: returnRef } : {}) };
      await this.write(folder, record); pendingWritten = true;
      const switched = await this.runSwitch(folder, record, ['--detach', target]);
      let after = null; try { after = await this.filtered(folder, await this.scan(folder)); } catch { /* scan failed */ }
      const judged = this.judgeOutcome(from, to, await this.head(folder), after, switched.exit, switched.result.stderr, switched.unlinkWarning);
      Object.assign(last, judged);
      if (['success', 'warning'].includes(judged.outcome)) {
        record.active = first ? { thread_id: input.thread_id, commit: target, return_point: from, return_ref: returnRef } : { ...record.active, thread_id: input.thread_id, commit: target };
        record.pending = null; if (!judged.reason) last.reason = 'Your copy is showing this thread.';
      } else if (judged.outcome === 'nothing-moved') {
        record.pending = null;
        if (first) { await this.git(folder, ['update-ref', '-d', returnRef]); await fsp.unlink(this.protectedPath(folder)).catch(() => {}); }
      } else this.markInterrupted(record, last, judged);
    } catch (error) {
      last.reason = error.message || 'Git could not switch your copy.';
      if (pendingWritten) { last.outcome = 'interrupted'; last.reason = 'A switch was interrupted. Press Finish to recover it, or Done after checking at your computer.'; }
    } finally { record.last = last; await this.write(folder, record); }
  }
  backupSummary(entry) { const { ref, label, files, files_count } = entry; return { ref, label, files, files_count }; }
  async keepMoved(folder, record, from) {
    const point = record.active?.return_point;
    if (point && (from.sha === point.sha || (point.branch && await this.resolveRef(folder, point.branch) === from.sha))) return;
    const already = await Promise.all(record.kept.filter(e => !e.old_identity).map(e => this.resolveRef(folder, e.ref)));
    if (already.includes(from.sha)) return;
    const ref = `refs/wheelchair/kept/${this.hash(folder).slice(0, 16)}/${crypto.randomBytes(4).toString('hex')}`;
    record.kept.push({ ref, label: `commits made while trying thread ${record.active.thread_id}`, thread_id: record.active.thread_id, at: new Date().toISOString() });
    await this.write(folder, record);
    if ((await this.git(folder, ['update-ref', ref, from.sha])).status !== 0) throw new Error('Git could not keep your commits.');
  }
  markInterrupted(record, last, judged) {
    if (judged.outcome === 'half-switched') {
      record.pending.half = true; Object.assign(record.pending, { files: judged.files || [], files_count: judged.files_count || 0 });
      if (!judged.reason) last.reason = 'A switch stopped partway. Press Finish to recover it, or Done after checking at your computer.';
    } else if (!judged.reason) last.reason = 'A switch was interrupted. Press Finish to recover it, or Done after checking at your computer.';
  }
  async dismiss(folder, record, deadline = Date.now() + this.requestBudget) {
    const remaining = () => Math.max(1, Math.min(this.metadataTimeout, deadline - Date.now()));
    const orphan = this.activeOrphan(record); if (orphan) { this.terminateOrphan(folder, orphan); return 'A switch is already running'; }
    const [lock, check] = await Promise.all([this.indexLock(folder, remaining()), this.folderCheck(folder, record, remaining())]);
    if (check === 'Git did not answer in time. Try again.') return check;
    if (lock) return 'Git may still be running in this folder. Check at your computer.';
    const pending = record.pending, active = record.active;
    const point = active?.return_point || pending?.return_point;
    const ref = active?.return_ref || pending?.return_ref;
    const owner = active?.thread_id || pending?.thread_id;
    const identity = (active || pending) && await this.identity(folder, remaining());
    if (identity?.timedOut) return 'Git did not answer in time. Try again.';
    const mismatch = (active || pending) && !this.sameIdentity(record.identity, identity);
    const keepReturn = () => {
      if (ref && !record.kept.some(entry => entry.ref === ref)) record.kept.push({ ref, label: `where your copy was before trying thread ${owner}`, thread_id: owner, ...(point?.branch ? { branch: point.branch.replace(/^refs\/heads\//, '') } : {}), at: new Date().toISOString(), ...(mismatch ? { old_identity: true } : {}) });
    };
    if (mismatch) {
      record.kept = record.kept.map(entry => ({ ...entry, old_identity: true }));
      keepReturn(); record.active = null;
    } else {
      const head = await this.head(folder, remaining());
      if (!head) return 'Git could not read the current commit.';
      if (pending?.op === 'try' && !head?.branch && this.sameHead(head, pending.to)) {
        record.active = pending.first ? { thread_id: pending.thread_id, commit: pending.to.sha, return_point: pending.return_point, return_ref: pending.return_ref } : { ...active, thread_id: pending.thread_id, commit: pending.to.sha };
      } else if (pending?.op === 'back' && this.sameHead(head, pending.to)) {
        if (ref && (await this.git(folder, ['update-ref', '-d', ref], remaining())).status !== 0) return 'Git could not delete the return pin.';
        record.active = null;
      } else if ((active && head?.branch) || (pending?.op === 'try' && pending.first)) {
        let contains = false;
        if (point?.branch && await this.resolveRef(folder, point.branch, remaining()) && remaining() > 1500) { const result = await this.git(folder, ['merge-base', '--is-ancestor', point.sha, point.branch], remaining() - 1500); contains = !result.error && !result.signal && result.status === 0; }
        if (ref && contains) {
          if ((await this.git(folder, ['update-ref', '-d', ref], remaining())).status !== 0) return 'Git could not delete the return pin.';
        } else if (ref) {
          if (!await this.resolveRef(folder, ref, remaining()) && (await this.git(folder, ['update-ref', ref, point.sha], remaining())).status !== 0) return 'Git could not keep your earlier commit.';
          keepReturn();
        }
        record.active = null;
      }
    }
    record.pending = null;
    if (!record.active) await fsp.unlink(this.protectedPath(folder)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await this.write(folder, record); return null;
  }
  async performRecover(input, folder, record) {
    const pending = record.pending;
    const last = { op: 'recover', thread_id: pending.thread_id, at: new Date().toISOString(), outcome: 'refused', reason: 'Git could not check your copy.' };
    let backedUp = null;
    const saveBackup = backup => { if (backup.backedUp) { backedUp = backup.backedUp; last.backed_up = this.backupSummary(backedUp); } };
    const failBackup = backup => {
      pending.half = true;
      pending.files = backup.files || []; pending.files_count = backup.files_count || 0;
      if (backup.restoreFailed || backup.reason === "These changes can't be backed up safely") pending.unrecoverable = true;
      last.reason = backup.reason || 'Git could not clear your copy.';
    };
    try {
      const protectedSet = new Set((await fsp.readFile(this.protectedPath(folder)).catch(error => { if (error.code === 'ENOENT') return Buffer.alloc(0); throw error; })).toString().split('\0'));
      let after = await this.scan(folder);
      let head = await this.head(folder);
      if (!head) return;
      if (![pending.from, pending.mid, pending.to].some(point => this.sameHead(head, point))) { last.reason = 'Your copy is in an unexpected state.'; return; }
      let filtered = after.filter(entry => !entry.untracked || !protectedSet.has(entry.path));
      if (filtered.length) {
        const label = pending.op === 'try' ? `files from a stopped switch to thread ${pending.thread_id}` : 'files from a stopped switch';
        const backup = await this.backupAndClear(folder, record, pending.thread_id, protectedSet, label, head);
        saveBackup(backup);
        if (backup.outcome) { failBackup(backup); return; }
        filtered = [];
      }
      if (!this.sameHead(await this.head(folder), head)) { last.reason = 'Your copy moved while recovering.'; return; }
      if (!filtered.length) delete pending.unlink_warning;
      let leg2After = null;
      if (pending.op === 'back' && pending.mid && this.sameHead(head, pending.mid)) {
        const resolved = await this.resolveBranch(folder, pending.to.branch);
        if (!resolved.target) { pending.half = true; if (resolved.missing) pending.unrecoverable = true; last.reason = resolved.reason; return; }
        if (resolved.target !== pending.mid.sha && await this.gitlinkChanged(folder, pending.mid.sha, resolved.target)) { pending.half = true; pending.unrecoverable = true; last.reason = 'Your earlier branch moved to a commit with submodule changes.'; return; }
        pending.to.sha = resolved.target;
        const switched = await this.runSwitch(folder, record, [pending.to.branch.replace(/^refs\/heads\//, '')]);
        after = null; try { after = await this.scan(folder); } catch { /* keep the journal */ }
        head = await this.head(folder);
        filtered = after && after.filter(entry => !entry.untracked || !protectedSet.has(entry.path));
        const judged = this.judgeOutcome(pending.mid, pending.to, head, filtered, switched.exit, switched.result.stderr, switched.unlinkWarning);
        if (['success', 'warning'].includes(judged.outcome)) leg2After = after;
        else if (judged.outcome === 'nothing-moved' || switched.exit === 'killed') {
          pending.half = true; last.outcome = judged.outcome === 'nothing-moved' ? 'nothing-moved' : 'interrupted';
          last.reason = switched.exit === 'killed' ? 'git took too long' : wayPaths(switched.result.stderr, switched.exit); return;
        } else {
          let backup = null;
          if (judged.outcome === 'half-switched' && filtered?.length) {
            backup = await this.backupAndClear(folder, record, pending.thread_id, protectedSet, 'files from a stopped switch', head);
            saveBackup(backup);
            if (!backup.outcome) filtered = [];
          }
          if (!this.sameHead(await this.head(folder), head)) { last.reason = 'Your copy moved while recovering.'; return; }
          if (this.sameHead(head, pending.to) && filtered && !filtered.length && !backup?.outcome) delete pending.unlink_warning;
          else {
            if (judged.outcome === 'half-switched') pending.half = true;
            if (backup?.outcome) failBackup(backup);
            else { Object.assign(pending, this.listFields(filtered || [])); last.reason = judged.reason || 'Git could not finish switching your copy.'; }
            if (this.sameHead(head, pending.mid) && switched.exit !== 0 && switched.exit !== 'killed') pending.unrecoverable = true;
            return;
          }
        }
      }
      if (this.sameHead(head, pending.to)) {
        if (pending.op === 'try') {
          record.active = pending.first ? { thread_id: pending.thread_id, commit: pending.to.sha, return_point: pending.return_point, return_ref: pending.return_ref } : { ...record.active, thread_id: pending.thread_id, commit: pending.to.sha };
          last.outcome = backedUp || pending.exit !== 0 ? 'warning' : 'success'; last.reason = 'Finished switching your copy to this thread.';
        } else {
          const ref = record.active?.return_ref || pending.return_ref;
          if (ref && (await this.git(folder, ['update-ref', '-d', ref])).status !== 0) throw new Error('Git could not delete the return pin.');
          record.active = null; await fsp.unlink(this.protectedPath(folder)).catch(error => { if (error.code !== 'ENOENT') throw error; });
          if (leg2After) { const before = new Set(pending.before_paths || []); const appeared = leg2After.filter(entry => pending.before_paths ? !before.has(entry.path) : (!entry.untracked || !protectedSet.has(entry.path))).map(entry => entry.path); if (appeared.length) { last.appeared = appeared.slice(0, 50); last.appeared_count = appeared.length; } }
          last.outcome = 'success'; last.reason = 'Finished switching back to your branch.';
        }
        record.pending = null;
      } else if (this.sameHead(head, pending.from)) {
        if (pending.first) { if (pending.return_ref && (await this.git(folder, ['update-ref', '-d', pending.return_ref])).status !== 0) throw new Error('Git could not delete the return pin.'); await fsp.unlink(this.protectedPath(folder)).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
        record.pending = null; last.outcome = 'success'; last.reason = backedUp ? 'Restored your copy and backed up the files from the stopped switch.' : 'Cleared the interrupted switch; your copy did not move.';
      } else { last.outcome = 'interrupted'; }
    } catch { last.reason = 'Git could not check your copy.'; }
    finally { record.last = last; await this.write(folder, record); }
  }
  async performBack(input, folder, record, from, target) {
    const last = { op: 'back', thread_id: input.thread_id, at: new Date().toISOString(), outcome: 'refused', reason: 'Git could not switch your copy.' };
    let pendingWritten = false;
    try {
      const active = record.active, point = active.return_point;
      if (point.branch) { const resolved = await this.resolveBranch(folder, point.branch); if (!resolved.target) throw new Error(resolved.reason); target = resolved.target; }
      const to = { branch: point.branch, sha: target };
      const before = await this.scan(folder);
      if (before.some(e => e.submodule) || await this.gitlinkChanged(folder, from.sha, target)) throw new Error("This thread changes a submodule, which isn't supported.");
      if (!from.branch && from.sha !== active.commit) await this.keepMoved(folder, record, from);
      const protectedSet = new Set((await fsp.readFile(this.protectedPath(folder)).catch(() => Buffer.alloc(0))).toString().split('\0'));
      const backup = await this.backupAndClear(folder, record, active.thread_id, protectedSet, `changes while trying thread ${active.thread_id}`, from);
      if (backup.backedUp) last.backed_up = this.backupSummary(backup.backedUp);
      if (backup.outcome) { Object.assign(last, { outcome: backup.outcome, reason: backup.reason, files: backup.files, files_count: backup.files_count }); return; }
      const finish = async () => {
        if ((await this.git(folder, ['update-ref', '-d', active.return_ref])).status !== 0) throw new Error('Git could not delete the return pin.');
        record.active = null; record.pending = null;
        await fsp.unlink(this.protectedPath(folder)).catch(error => { if (error.code !== 'ENOENT') throw error; });
      };
      if (this.sameHead(from, to)) { await finish(); Object.assign(last, { outcome: 'success', reason: 'Your copy is back where it was.' }); return; }
      const mid = point.branch ? { branch: null, sha: target } : to;
      record.pending = { op: 'back', first: false, thread_id: input.thread_id, from, to, ...(point.branch ? { mid } : {}), before_paths: before.filter(e => e.untracked).map(e => e.path) };
      await this.write(folder, record); pendingWritten = true;
      const leg = async (source, destination, args) => {
        const switched = await this.runSwitch(folder, record, args);
        let after = null; try { after = await this.scan(folder); } catch { /* scan failed */ }
        const filtered = after && await this.filtered(folder, after);
        return { ...this.judgeOutcome(source, destination, await this.head(folder), filtered, switched.exit, switched.result.stderr, switched.unlinkWarning), after };
      };
      let judged = await leg(from, mid, ['--detach', target]);
      if (point.branch && ['success', 'warning'].includes(judged.outcome)) {
        const resolved = await this.resolveBranch(folder, point.branch);
        if (!resolved.target) { record.pending.half = true; if (resolved.missing) record.pending.unrecoverable = true; last.reason = resolved.reason; return; }
        if (resolved.target !== target && await this.gitlinkChanged(folder, target, resolved.target)) { record.pending.half = true; record.pending.unrecoverable = true; last.reason = 'Your earlier branch moved to a commit with submodule changes.'; return; }
        to.sha = resolved.target; await this.write(folder, record);
        judged = await leg(mid, to, [point.branch.replace(/^refs\/heads\//, '')]);
        if (judged.outcome === 'nothing-moved') record.pending.half = true;
      }
      const { after, ...outcome } = judged; Object.assign(last, outcome);
      if (['success', 'warning'].includes(judged.outcome)) {
        const prior = new Set(before.map(e => e.path)), appeared = after.filter(e => !prior.has(e.path)).map(e => e.path);
        last.appeared = appeared.slice(0, 50); last.appeared_count = appeared.length; if (!judged.reason) last.reason = 'Your copy is back where it was.';
        await finish();
      } else if (judged.outcome === 'nothing-moved' && !record.pending.half) record.pending = null;
      else this.markInterrupted(record, last, judged);
    } catch (error) {
      last.reason = error.message || 'Git could not switch your copy.';
      if (pendingWritten) { last.outcome = 'interrupted'; last.reason = 'A switch was interrupted. Press Finish to recover it, or Done after checking at your computer.'; }
    } finally { record.last = last; await this.write(folder, record); }
  }
  async status(input, folder = this.folder(input.project), deadline = Date.now() + this.requestBudget) {
    const remaining = () => Math.max(1, Math.min(this.metadataTimeout, deadline - Date.now()));
    const lock = this.lockState(folder), generation = lock.generation;
    const record = await this.read(folder);
    const orphan = this.activeOrphan(record); if (orphan) { this.terminateOrphan(folder, orphan); return this.lightweightStatus(record, { state: 'busy', busy: true }); }
    const [head, refused, targetRes, kept, identity, indexLock] = await Promise.all([
      this.head(folder, remaining()), this.folderCheck(folder, record, remaining()), this.git(folder, ['rev-parse', '--verify', '--quiet', `refs/heads/${input.branch === undefined ? idOnly(input.thread_id) : input.branch}^{commit}`], remaining()),
      Promise.all((record.kept || []).map(async entry => ({ ...entry, missing: entry.old_identity ? true : !await this.resolveRef(folder, entry.ref, remaining()), old_identity: !!entry.old_identity }))),
      record.active || record.pending ? this.identity(folder, remaining()) : null, this.indexLock(folder, remaining())
    ]);
    const targetTimedOut = targetRes.error?.code === 'ETIMEDOUT', target = targetRes.status === 0 ? targetRes.stdout.trim() : null;
    // Nothing new: the thread's branch is already contained in what the folder shows (a thread with no commits of its own yet).
    const ancestryRes = !!target && !!head?.sha && remaining() >= 500 ? await this.git(folder, ['merge-base', '--is-ancestor', target, head.sha], remaining()) : null;
    const ancestryTimedOut = ancestryRes?.error?.code === 'ETIMEDOUT', nothingNew = ancestryRes?.status === 0;
    const busy = !!orphan || lock.held || generation !== lock.generation;
    const mismatch = (record.active || record.pending) && !identity?.timedOut && !this.sameIdentity(record.identity, identity);
    const timedOut = refused === 'Git did not answer in time. Try again.' || targetTimedOut || ancestryTimedOut;
    let state = 'none';
    if (mismatch) state = 'mismatch';
    else if (busy) state = 'busy';
    else if (!head || timedOut) state = 'error';
    else if (record.pending && ![record.pending.from, record.pending.mid, record.pending.to].some(point => this.sameHead(head, point))) state = 'unexpected';
    else if (record.pending?.half) state = 'half';
    else if (record.pending) state = 'interrupted';
    else if (record.active && head?.branch) state = 'stale';
    else if (record.active && head?.sha !== record.active.commit) state = 'moved';
    else if (record.active) state = record.active.thread_id === input.thread_id ? 'trying-this' : 'trying-other';
    const pending = ['interrupted', 'half', 'unexpected'].includes(state) ? record.pending : null;
    const earlier = pending && (pending.return_point || record.active?.return_point || pending.from);
    const files = pending?.files || [];
    return { version: record.version, state, head: head ? { branch: head.branch ? head.branch.replace(/^refs\/heads\//, '') : null, sha: head.sha } : null, active_thread_id: record.active?.thread_id || null, active_commit: record.active?.commit || null,
      target_available: !!target, nothing_new: nothingNew, newest: state === 'trying-this' && !!target && target !== record.active.commit,
      refused: !head && state === 'error' ? 'Git could not read the current commit.' : (timedOut && !refused ? 'Git did not answer in time. Try again.' : refused), unrecoverable: !!record.pending?.unrecoverable, earlier_branch: earlier ? (earlier.branch ? earlier.branch.replace(/^refs\/heads\//, '') : earlier.sha.slice(0, 7)) : null,
      files: files.slice(0, 50), files_count: pending ? (pending.files_count ?? files.length) : 0,
      index_lock: busy ? null : indexLock, last: record.last || null, kept };
  }
}
module.exports = { TryService, wayPaths, readProcStart };
