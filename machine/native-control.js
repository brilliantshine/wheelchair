#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { digest, validId } = require('./lib/native/journal');
const { reconnect, call } = require('./lib/native/runner');

async function main([op, name, seq, stateDir = path.join(os.homedir(), '.local/state/wheelchair')]) {
  if (!validId(name) || !['inspect', 'takeover', 'return'].includes(op)) {
    throw Error('Usage: node machine/native-control.js inspect|takeover|return SESSION [EVENT] [STATE_DIR]');
  }
  const root = path.join(stateDir, 'native');
  const { launch } = JSON.parse(fs.readFileSync(path.join(root, digest(name), 'owner.json'), 'utf8'));
  if (launch.name !== name) throw Error('Unexpected launch');
  const handle = reconnect(root, launch);
  const inspect = () => call(handle, { op: 'inspect' });
  if (op === 'inspect') {
    const state = await call(handle, { op: 'inspect', detail: true });
    console.log(JSON.stringify({ cli: handle.cli, version: state.versionString, work: state.work,
      event: state.latest, commands: state.commands, approvals: state.permissions.length, activity: state.activity || null }));
    return;
  }
  if (op === 'return') {
    await call(handle, { op, seq: Number(seq) });
    for (let i = 0; i < 1030; i++) {
      await delay(100);
      if ((await inspect()).work !== 'starting') return console.log('Wheelchair resumed.');
    }
    throw Error('Return unconfirmed. Inspect this launch before proceeding.');
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Open an interactive terminal on the agent machine.');
  const tty = fs.readlinkSync('/proc/self/fd/0');
  await call(handle, { op, tty });
  while (true) {
    await delay(250);
    const state = await inspect();
    if (state.work === 'manual_ended') {
      console.log('Automatic delivery remains paused. Review any manual changes and queued messages.');
      console.log('To return control, run node machine/native-control.js return ' + name + ' ' + state.latest);
      return;
    }
    if (!['pausing', 'manual'].includes(state.work)) throw Error('Unexpected control transition');
  }
}

main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
