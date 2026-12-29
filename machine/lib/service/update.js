'use strict';
const path = require('node:path');
const { readJson, atomicWrite } = require('./files');
const { json, die } = require('./values');
const fs = require('node:fs');
const os = require('node:os');
const updateGit = require('../../update-runner');
const { commandAsync } = require('./run-command');
const { spawn } = require('node:child_process');

class UpdateMethods {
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
}
module.exports = { UpdateMethods };
