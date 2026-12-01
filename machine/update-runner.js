#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
let activeLog = null;
const scrub = s => String(s || '').replace(/[?&]token=[^\s&'"]+/gi, '?token=[redacted]');
function appendLog(log, text) {
  if (!log || !text) return;
  fs.mkdirSync(path.dirname(log), { recursive: true, mode: 0o700 });
  fs.appendFileSync(log, scrub(text));
}
function run(root, args, log = activeLog) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  appendLog(log, (r.stdout || '') + (r.stderr || ''));
  return r;
}
function git(root, ...args) {
  const r = run(root, args);
  if (r.status !== 0 || r.error) throw new Error(scrub(r.stderr || r.error?.message || 'git failed').trim());
  return r.stdout.trim();
}
function isAncestor(root, a, b) {
  const r = run(root, ['merge-base', '--is-ancestor', a, b]);
  if (r.error || (r.status !== 0 && r.status !== 1)) throw new Error(scrub(r.stderr || r.error?.message || 'git merge-base failed').trim());
  return r.status === 0;
}
const atOrBehind = (root, sha, target) => sha === target || isAncestor(root, sha, target);
function localMainSha(root) {
  const r = run(root, ['show-ref', '--verify', '--quiet', 'refs/heads/main']);
  if (r.status === 1) return null;
  if (r.status !== 0 || r.error) throw new Error(scrub(r.stderr || r.error?.message || 'git show-ref failed').trim());
  return git(root, 'rev-parse', '--verify', 'refs/heads/main');
}
function branch(root) {
  const r = run(root, ['symbolic-ref', '--short', '-q', 'HEAD']);
  if (r.status === 1) return null;
  if (r.status !== 0 || r.error) throw new Error(scrub(r.stderr || r.error?.message || 'git symbolic-ref failed').trim());
  return r.stdout.trim();
}
function safety(root, channel, target) {
  const b = branch(root);
  if (b !== null && b !== 'main') return ['wrong_branch', `The wheelchair folder is on branch "${b}". Switch it back to main before updating.`];
  // Edits to plan files (docs/plans/, e.g. a plan picture the viewer re-laid out) do not block an update:
  // the checkout carries them over. Only an edit to a file the update itself changes still refuses.
  // Staged (index vs HEAD) and unstaged (working copy vs index) edits, so a staged edit hidden by a restored working copy still counts.
  const edited = [...new Set([['--cached', 'HEAD'], []].flatMap(extra => {
    const changed = run(root, ['diff', '--name-only', '--no-renames', '-z', ...extra]);
    if (changed.status !== 0 || changed.error) throw new Error(scrub(changed.stderr || changed.error?.message || 'git diff failed').trim());
    return changed.stdout.split('\0').filter(Boolean);
  }))];
  const planEdits = edited.filter(f => f.startsWith('docs/plans/'));
  if (edited.length > planEdits.length || git(root, 'ls-files', '--unmerged') || ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge', 'rebase-apply'].some(f => fs.existsSync(path.join(root, '.git', f)))) return ['dirty_tree', 'Local uncommitted changes in the wheelchair folder would be overwritten. Commit or stash them before updating.'];
  const clash = planEdits.length ? run(root, ['diff', '--name-only', '--no-renames', '-z', 'HEAD', target, '--', ...planEdits.map(f => `:(literal)${f}`)]) : null;
  if (clash && (clash.status !== 0 || clash.error)) throw new Error(scrub(clash.stderr || clash.error?.message || 'git diff failed').trim());
  const clashed = clash ? clash.stdout.split('\0').filter(Boolean) : [];
  if (clashed.length) return ['dirty_tree', `This update changes plan files you have edited in the wheelchair folder: ${clashed.join(', ')}. Commit or discard those edits before updating.`];
  const main = channel === 'main' ? localMainSha(root) : null;
  const published = ref => !!(git(root, 'branch', '-r', '--contains', ref) || git(root, 'tag', '--points-at', ref));
  if (!published('HEAD') || (main && !published('refs/heads/main'))) return ['unpushed_commits', 'There are local commits in the wheelchair folder that are not on origin. Push or remove them before updating.'];
  const head = git(root, 'rev-parse', 'HEAD');
  if (!atOrBehind(root, head, target) || (main && !atOrBehind(root, main, target))) return ['ahead_of_target', 'The wheelchair folder is ahead of the target version; refusing to downgrade.'];
  return null;
}
function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function main() {
  const args = {}; for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].slice(2)] = process.argv[i + 1];
  const root = args.root, file = args['state-file'], log = args['log-file'], channel = args.channel, target = args['target-sha'], label = args['target-label'], from = args['from-sha'];
  activeLog = log;
  const common = { channel, from_sha: from, target_sha: target, target_label: label, last_attempted_sha: target };
  try {
    const refusal = safety(root, channel, target); if (refusal) throw new Error(refusal[1]);
    const head = git(root, 'rev-parse', 'HEAD'), b = branch(root);
    if (!(head === target && (channel === 'main' ? b === 'main' : b === null))) {
      const r = run(root, channel === 'main' ? ['checkout', '-B', 'main', target] : ['checkout', '--detach', args['target-tag']], log);
      if (r.status !== 0 || r.error) throw new Error(r.stderr || r.error?.message || 'Git checkout failed');
    }
    const install = process.env.WHEELCHAIR_UPDATE_INSTALL_CMD;
    const r = spawnSync('bash', install ? ['-c', install] : [path.join(root, 'install.sh')], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    appendLog(log, (r.stdout || '') + (r.stderr || ''));
    if (r.status !== 0 || r.error) throw new Error(r.stderr || r.error?.message || `Installer exited ${r.status}`);
    const now = new Date().toISOString();
    writeState(file, { state: 'succeeded', updated_at: now, last_checked_at: now, channel, from_sha: from, to_sha: target, target_label: label, current_sha: target, current_label: label, update_available: false, ahead_of_release: false, last_attempted_sha: target, last_failed_sha: null, last_failed_error: null, error: null, error_phase: null });
  } catch (e) {
    const error = scrub(e.message).trim();
    writeState(file, { ...common, state: 'error', error_phase: 'run', error, failed_at: new Date().toISOString(), last_failed_sha: target, last_failed_error: error });
    process.exitCode = 1;
  }
}
if (require.main === module) main();
module.exports = { git, isAncestor, atOrBehind, localMainSha, branch, safety };
