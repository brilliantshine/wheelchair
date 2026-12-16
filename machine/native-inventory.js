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

async function inventory(stateDir, live = terminals()) {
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
  return { localOnly: true, legacy: live ? agents.length : null, legacyByProviderAndRole: tally,
    native: { running, stopped, unknown, uncertain, unresolvedTools, missingContext },
    localDrainBlocked: !live || Boolean(agents.length || unknown || uncertain || unresolvedTools || missingContext) };
}

if (require.main === module) {
  inventory(process.argv[2] || path.join(require('node:os').homedir(), '.local/state/wheelchair')).then(report => {
    console.log(JSON.stringify(report, null, 2));
    if (report.localDrainBlocked) process.exitCode = 2;
  }).catch(() => { console.error('Unable to verify local session inventory'); process.exitCode = 1; });
}
module.exports = { inventory };
