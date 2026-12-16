#!/usr/bin/env node
'use strict';

// Read only. A missing socket or failed listing never proves an agent exited.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { NativeOwners } = require('./lib/native/owners');
const { recover } = require('./lib/native/journal');

function terminals() {
  const result = spawnSync('tmux', ['list-sessions', '-F', '#{session_name}'], { encoding: 'utf8', timeout: 3000 });
  return result.status === 0 ? result.stdout.trim().split('\n') : null;
}

// A positive process drain is separate from delivery reconciliation. Never
// infer acceptance from an absent pane or replay anything during inspection.
function legacyWork(sessions) {
  let pending = 0, unknown = 0, awaitingCompletion = 0, candidateSessions = 0, transferred = 0;
  for (const s of Object.values(sessions)) {
    if (s.transport === 'native' || !s.lead_input || s.name?.startsWith('wc-login-')) continue;
    if (Object.keys(s.lead_input.pending_candidates || {}).length) candidateSessions++;
    for (const row of Object.values(s.lead_input.receipts || {})) {
      if (!row) continue;
      if (row.terminal_transferred) { transferred++; continue; }
      if (['pending', 'buffered', 'queued'].includes(row.disposition)) pending++;
      if (row.disposition === 'unknown') unknown++;
      if (row.disposition === 'accepted' && !row.no_completion_due
          && (row.turn_state !== 'ended' || !row.completion_applied)) awaitingCompletion++;
    }
  }
  return { pending, unknown, awaitingCompletion, candidateSessions, transferred };
}

function registry(stateDir) {
  const local = JSON.parse(fs.readFileSync(path.join(stateDir, 'machine.json'), 'utf8'));
  const entries = Object.values(JSON.parse(fs.readFileSync(path.join(stateDir, 'machines.json'), 'utf8')));
  const matches = entries.filter(m => local.host && (m.address || m.host) === local.host
    && (m.port || 7374) === (local.port || 7374));
  // Do not trust cached last_seen or infer a remote machine's compatibility.
  return { registered: entries.length, localMatches: matches.length,
    unverified: entries.length - Number(matches.length === 1) };
}

async function inventory(stateDir, live = terminals(), fleet = false) {
  const sessions = JSON.parse(fs.readFileSync(path.join(stateDir, 'sessions.json'), 'utf8'));
  const agents = (live || []).filter(name => name.startsWith('wc-') && !name.startsWith('wc-login-'));
  const tally = {};
  for (const name of agents) {
    const session = sessions[name];
    const group = session?.cli && session?.role ? session.cli + '/' + session.role : 'unregistered';
    tally[group] = (tally[group] || 0) + 1;
  }
  const owners = new NativeOwners({ stateDir, sessions });
  owners.load();
  let uncertain = 0, unresolvedTools = 0, unknown = owners.invalid.size, running = 0, stopped = 0, missingContext = 0;
  for (const session of Object.values(sessions)) {
    if (session.transport === 'native' && !owners.matches(owners.owners.get(session.name), session)) unknown++;
  }
  for (const handle of owners.owners.values()) {
    try {
      const state = await owners.inspect(handle.launch);
      const { events, receipts, truncated } = recover(handle.directory, handle.launch);
      if (truncated || !['running', 'stopped'].includes(state.process)) unknown++;
      else if (state.process === 'stopped') stopped++;
      else {
        running++;
        if (!owners.matches(handle, sessions[handle.launch.name])) unknown++;
      }
      uncertain += [...receipts.values()].filter(row => row.outcome === 'uncertain').length;
      const tools = new Set(), contexts = new Set();
      for (const event of events) {
        if (event.type === 'tool_reserved') tools.add(event.key);
        if (event.type === 'tool_confirmed') tools.delete(event.key);
        if (event.type === 'handoff') contexts.add(event.id);
        if (event.type === 'handoff_confirmed') contexts.delete(event.id);
      }
      unresolvedTools += tools.size;
      missingContext += contexts.size;
    } catch { unknown++; }
  }
  const legacyReceipts = legacyWork(sessions);
  const localDrainBlocked = !live || Boolean(agents.length || unknown || uncertain || unresolvedTools || missingContext);
  const machines = fleet ? registry(stateDir) : undefined;
  const deliveryBlocked = Boolean(legacyReceipts.pending || legacyReceipts.unknown || legacyReceipts.awaitingCompletion
    || legacyReceipts.candidateSessions);
  return { localOnly: true, legacy: live ? agents.length : null, legacyByProviderAndRole: tally,
    native: { running, stopped, unknown, uncertain, unresolvedTools, missingContext },
    legacyReceipts, deliveryBlocked, localDrainBlocked,
    ...(fleet ? { machines, inventoryBlocked: localDrainBlocked || deliveryBlocked
      || machines.localMatches !== 1 || machines.unverified !== 0 } : {}) };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const state = args.find(arg => arg !== '--registry') || path.join(require('node:os').homedir(), '.local/state/wheelchair');
  inventory(state, terminals(), args.includes('--registry')).then(report => {
    console.log(JSON.stringify(report, null, 2));
    if (report.localDrainBlocked || report.deliveryBlocked || report.inventoryBlocked) process.exitCode = 2;
  }).catch(() => { console.error('Unable to verify local session inventory'); process.exitCode = 1; });
}
module.exports = { inventory };
