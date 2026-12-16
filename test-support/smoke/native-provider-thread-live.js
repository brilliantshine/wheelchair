'use strict';

// Up to three synthetic turns on one installed CLI. Only the scoped handoff
// tools may be approved. Never answer a trust, account, or shell prompt.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const cli = process.argv[3];
assert.ok(process.argv[2] === '--live' && ['agy', 'kimi', 'pi'].includes(cli), 'Use --live with agy, kimi or pi');
require('../../viewer/test/helpers/isolate-models');
const { setupRealMachine } = require('../../viewer/test/helpers/real-machine');
const { api } = require('../../viewer/test/helpers/app');
const connector = require('../../connectors').machine(cli);
const home = process.env.HOME;
const originalPath = process.env.PATH;
const marker = randomUUID();
async function until(read, limit = 120000) {
  const deadline = Date.now() + limit;
  do {
    if (await read()) return;
    await delay(150);
  } while (Date.now() < deadline);
  throw Error('Timed out waiting for native delivery');
}
async function smoke() {
  if (cli === 'kimi') {
    process.env.KIMI_CODE_HOME ||= path.join(home, '.kimi-code');
    process.env.PATH = path.join(home, '.kimi-code/bin') + path.delimiter + originalPath;
  }
  const executable = require('node:child_process').execFileSync('sh', ['-c', 'command -v "$1"', 'sh', cli], { encoding: 'utf8' }).trim();
  assert.ok(path.isAbsolute(executable));
  // Use a synthetic role, never the user's project or thread history.
  connector.native.roleInput = () => '[wc:role] You are a synthetic queue fixture. No commands, tools or files after confirming the handoff. ' +
    ' '.repeat(18000) + 'Answer the first turn with READY. For subsequent turns return only the marker requested by the user.';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    Object.assign(instance.options, { nativePilotProject: project, nativeReadOnlyTools: true, nativeHistoryProvider: cli });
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
    await fs.writeFile(bin, '#!/bin/sh\ncase "$1" in acp|models|--mode|--version) ;; *) exit 1 ;; esac\n' +
      'export HOME=' + quote(home) + '\nexec ' + quote(executable) + ' "$@"\n', { mode: 0o700 });
    if (connector.checkVersion) await instance.checkVersion(cli);
    const start = instance.startIn.bind(instance);
    instance.startIn = (input, ...args) => {
      assert.ok(input.cli === cli && input.role === 'lead');
      return start({ ...input, required_native_protocol: 1 }, ...args);
    };
  } });
  const service = ctx.instance;
  service.config.hub_url = ctx.server.url;
  const provider = require('../../connectors').manifest(cli).provider;
  const request = (url, body, method = 'POST') => api(ctx, url, { method, body, timeoutMs: 65000 });
  try {
    if (cli === 'pi') assert.equal((await request('/settings/models',
      { provider, slot: 'heavy', model: 'qwen/qwen3.5-9b', effort: 'low' }, 'PUT')).status, 200);
    if (cli === 'agy') assert.equal((await request('/settings/models',
      { provider, slot: 'heavy', model: 'gemini-4-neon', effort: 'low' }, 'PUT')).status, 200);
    assert.equal((await request('/settings/balancing', { lead_order: [provider] }, 'PUT')).status, 200);
    const made = await request('/threads', { project: ctx.project, cli });
    const lead = made.body.sessions?.[0];
    assert.ok(lead?.transport === 'native' && lead.cli === cli, 'Native lead was not admitted');
    const route = '/threads/' + made.body.id;
    const owner = service.nativeOwners.owners.get(lead.name);
    const chat = async () => (await api(ctx, route + '/chat')).body;
    const evidence = () => require('../../machine/lib/native/journal').recover(owner.directory, owner.launch).events;
    const ended = () => {
      const events = evidence();
      assert.ok(!events.some(e => ['fault', 'stopped'].includes(e.type)), 'Runner exited during delivery');
      return events.filter(e => e.type === 'settled');
    };
    const reviewed = new Set();
    await until(async () => {
      const review = (await api(ctx, route + '/native-review')).body.review;
      if (review && !reviewed.has(review.key)) {
        assert.equal(review.kind, 'tool');
        assert.match(review.command, /^Wheelchair tool wheelchair_(read|ack)_context\(\)$/);
        assert.equal(review.cwd, owner.cwd || lead.worktree);
        assert.ok(reviewed.size < 6);
        const answer = await request(route + '/native-review', { key: review.key, decision: 'allow' });
        assert.ok(answer.status >= 200 && answer.status < 300);
        reviewed.add(review.key);
      }
      return ended().length && (await chat()).thread.sessions[0].turn_ended;
    });
    assert.ok(evidence().some(e => e.type === 'handoff_confirmed'), 'Role was not confirmed');
    console.log(cli, 'handoff confirmed', lead.native_runtime.versionString);
    const post = client_id => request(route + '/messages', { text: 'Reply only with ' + marker + '. No tools.', client_id, ...(cli === 'pi' && { intent: 'next' }) });
    assert.equal((await post('first')).status, 202);
    // A short reply can settle before the first chat poll. Send the next
    // thought immediately, including while the first receipt is pending.
    assert.equal((await post('second')).status, 202);
    await until(async () => {
      const saved = (await chat()).thread.sessions[0];
      return ended().length === 3 && saved.turn_ended && !saved.queue?.length;
    });
    assert.deepEqual(ended().map(e => e.status), ['completed', 'completed', 'completed']);
    assert.equal(new Set(ended().map(e => e.turn)).size, 3);
    await until(async () => (await chat()).items.filter(item => item.type === 'assistant' && item.text?.trim() === marker).length === 2);
    await until(async () => {
      const res = await request(route + '/archive', {});
      assert.equal(res.status, 200);
      return !res.body.pending;
    });
    assert.equal((await service.nativeOwners.inspect(owner.launch)).process, 'stopped');
    console.log(cli, 'two identical follow-ups completed and visible, archive confirmed');
  } finally {
    try {
      for (const owner of service.nativeOwners.owners.values()) await until(() => service.nativeOwners.stop(owner.launch), 10000);
    } finally { await ctx.close(); }
  }
}
smoke().catch(error => { console.error(cli, error.message); process.exitCode = 1; });
