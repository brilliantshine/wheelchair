'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

// Resolve before the test harness substitutes its home and command shims.
function locate(cli, home) {
  assert.ok(['pi', 'kimi', 'agy', 'claude'].includes(cli));
  if (cli === 'kimi') {
    process.env.KIMI_CODE_HOME ||= path.join(home, '.kimi-code');
    process.env.PATH = path.join(home, '.kimi-code/bin') + path.delimiter + process.env.PATH;
  }
  const executable = require('node:child_process').execFileSync('sh', ['-c', 'command -v "$1"', 'sh', cli], { encoding: 'utf8' }).trim();
  assert.ok(path.isAbsolute(executable));
  return executable;
}

async function install({ instance, root, cli, connector, executable, home, aside = false }) {
  if (cli === 'agy') {
    const find = connector.findTranscript;
    connector.findTranscript = session => {
      // The disposable machine has a separate home from the live CLI.
      const temporary = process.env.HOME;
      try { process.env.HOME = home; return find(session); }
      finally { process.env.HOME = temporary; }
    };
  }
  if (cli === 'pi') {
    // Point read-only account and transcript discovery at the same normal
    // CLI profile that the wrapper below uses. Never copy credentials.
    const profile = path.join(home, '.pi/agent');
    const { loginStatus, findTranscript } = connector;
    connector.loginStatus = dir => loginStatus(dir || profile);
    connector.findTranscript = (session, dir) => findTranscript(session, dir || profile);
  }
  const bin = path.join(root, 'bin', cli);
  await fs.rm(bin, { force: true });
  // Only the CLI gets its usual home. Wheelchair keeps its own temporary home.
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  if (cli === 'claude') {
    // The fixture keeps its own account registry. Only the installed CLI
    // and session-ID transcript lookup use the existing personal profile.
    const account = process.env.WHEELCHAIR_SMOKE_CLAUDE_ACCOUNT || 'personal';
    assert.match(account, /^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Invalid Claude account name');
    const profile = path.join(home, '.wheelchair/accounts', account);
    assert.ok((await fs.stat(profile)).isDirectory(), 'Claude account folder does not exist');
    const find = connector.findTranscript;
    connector.findTranscript = session => find(session, profile);
    const fork = aside ? '"-p --output-format") [ "$3" = json ] && [ -n "$WHEELCHAIR_ASIDE_TURN" ] || exit 1 ;; ' : '';
    await fs.writeFile(bin, '#!/bin/sh\ncase "$1 $2" in "--version "|"auth status"|"-p --verbose") ;; ' + fork + '*) exit 1 ;; esac\n' +
      'export HOME=' + quote(home) + ' CLAUDE_CONFIG_DIR=' + quote(profile) + '\nexec ' + quote(executable) + ' "$@"\n', { mode: 0o700 });
    if (connector.checkVersion) await instance.checkVersion(cli);
    return;
  }
  if (aside && cli === 'agy') {
    // Print mode requires full access. Keep its profile writes in a private
    // overlay shared only by the two aside turns. Never fall back to the host.
    const sandbox = process.env.WHEELCHAIR_SMOKE_SANDBOX;
    assert.ok(sandbox && path.isAbsolute(sandbox), 'Set WHEELCHAIR_SMOKE_SANDBOX to Bubblewrap');
    const profile = path.join(home, '.gemini');
    const upper = path.join(root, 'aside-upper'), work = path.join(root, 'aside-work');
    for (const dir of [upper, work]) await fs.mkdir(dir, { mode: 0o700 });
    await fs.writeFile(bin, [
      '#!/bin/sh', 'export HOME=' + quote(home), 'case "$1" in',
      'acp|models|--version) exec ' + quote(executable) + ' "$@" ;;',
      '-p=*) [ "$2 $3" = "--output-format json" ] && [ -n "$WHEELCHAIR_ASIDE_TURN" ] || exit 1 ;;',
      '*) exit 1 ;; esac',
      quote(sandbox) + ' --die-with-parent --unshare-pid --ro-bind / / --dev /dev --proc /proc ' +
        '--overlay-src ' + quote(profile) + ' --overlay ' + [upper, work, profile].map(quote).join(' ') +
        ' --tmpfs /tmp --ro-bind "$PWD" "$PWD" --chdir "$PWD" -- ' + quote(executable) + ' "$@"',
      'status=$?', 'chmod 700 ' + quote(path.join(work, 'work')), 'exit "$status"',
    ].join('\n') + '\n', { mode: 0o700 });
    if (connector.checkVersion) await instance.checkVersion(cli);
    return;
  }
  const print = aside && cli === 'pi'
    ? '--provider) [ "$2" = openrouter ] && [ "$5 $6 $7" = "--mode json -p" ] && [ -n "$WHEELCHAIR_ASIDE_TURN" ] || exit 1 ;; '
    : '';
  await fs.writeFile(bin, '#!/bin/sh\ncase "$1" in acp|models|--mode|--version) ;; ' + print + '*) exit 1 ;; esac\n' +
    'export HOME=' + quote(home) + '\nexec ' + quote(executable) + ' "$@"\n', { mode: 0o700 });
  if (connector.checkVersion) await instance.checkVersion(cli);
}

module.exports = { locate, install };
