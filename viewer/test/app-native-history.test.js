'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { thread, api } = require('./helpers/app');
const { setupRealMachine } = require('./helpers/real-machine');

async function until(read) {
  for (let i = 0; i < 200; i++) {
    const result = await read();
    if (result) return result;
    await delay(50);
  }
  throw Error('Timed out waiting for native input');
}

for (const profile of ['read-only', 'messaging', 'lead']) test(profile + ' profile Claude lead receives role and tool profile, accepts a correction and settles once', { timeout: 40000 }, async t => {
  const messaging = profile !== 'read-only';
  const full = profile === 'lead';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    Object.assign(instance.options, { nativePilotProject: project, ...(full ? { nativePilotProviders: ['claude'], nativePilotChildren: true } : messaging ? { nativeMessagingProvider: 'claude' } : { nativeReadOnlyTools: true, nativeHistoryProvider: 'claude' }) });
    await fs.writeFile(path.join(root, 'bin', 'claude'), `#!${process.execPath}
const fs = require('node:fs');
const argv = process.argv;
if (argv[2] === '--version') { console.log('2.1.348 (Claude Code)'); process.exit(0); }
if (argv[2] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); }
const value = flag => argv[argv.indexOf(flag) + 1];
if (!argv.includes('--strict-mcp-config') || value('--tools') !== '' || !fs.statSync(value('--append-system-prompt-file')).size) process.exit(1);
const session_id = value('--session-id');
const entry = JSON.parse(value('--mcp-config')).mcpServers.wheelchair;
const tool = require(entry.args[0]).connect(entry.args[1]);
const reporter = tool.tools.length === 2 && tool.tools.every(t => t.name.endsWith('_context'));
if (process.env.WHEELCHAIR_SESSION_TOKEN) process.exit(2);
if (!reporter && tool.tools.some(t => t.name === 'wheelchair_message') !== ${messaging}) process.exit(2);
if (tool.tools.some(t => t.name === 'wheelchair_session_start') !== (${full} && !reporter)) process.exit(2);
const send = body => console.log(JSON.stringify({ session_id, ...body }));
let n = 0;
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const row = JSON.parse(line);
  if (row.type === 'control_request') return send({ type: 'control_response', response: { request_id: row.request_id, subtype: 'success' } });
  if (reporter) {
    send(row);
    return setTimeout(() => send({ type: 'result', subtype: 'success', result: 'MCP research complete' }), 500);
  }
  n++;
  fs.appendFileSync(${JSON.stringify(path.join(root, 'inputs'))}, row.uuid + '\\n');
  if (n === 2) await tool.execute('wheelchair_session_history', {});
  if (n === 4 && row.message.content.startsWith('deliver ')) {
    const to = row.message.content.split(' ')[1].split('\\n')[0];
    const message = { to, text: 'synthetic MCP question', asks: true };
    const dispatch = () => tool.execute('wheelchair_message', message, 'retry');
    await Promise.all([dispatch(), dispatch()]);
  }
  if (row.message.content.startsWith('launch research')) {
    const args = { role: 'researcher', title: 'Fixture', attempt: 'mcp-research', brief: 'Synthetic fixture' };
    await tool.execute('wheelchair_session_start', args, 'research');
  }
  if (row.message.content.includes('MCP research complete')) {
    fs.appendFileSync(${JSON.stringify(path.join(root, 'reports'))}, 'received');
  }
  send(row);
  if (n !== 2) send({ type: 'result', subtype: 'success', result: 'done' });
});`, { mode: 0o755 });
  } });
  const { instance } = ctx;
  t.after(async () => {
    try {
      for (const owner of instance.nativeOwners.owners.values()) await until(() => instance.nativeOwners.stop(owner.launch));
    } finally { await ctx.close(); }
  });
  instance.config.hub_url = ctx.server.url;
  const made = await thread(ctx, { project: ctx.project, cli: 'claude', message: 'first' });
  assert.ok(made.id, JSON.stringify(made).slice(0, 300));
  const lead = made.sessions[0];
  assert.equal(lead.transport, 'native');
  assert.equal(lead.cli, 'claude');
  const route = '/threads/' + made.id;
  const current = async () => (await api(ctx, route + '/chat')).body.thread.sessions[0];
  await until(async () => (await current()).native_turn);
  const response = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'second', client_id: 'second' } });
  assert.equal(response.status, 202);
  await until(async () => (await current()).turn_ended);
  const ids = (await fs.readFile(path.join(ctx.root, 'inputs'), 'utf8')).trim().split('\n');
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 3);
  const owner = instance.nativeOwners.owners.get(lead.name);
  const { events } = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
  assert.equal(events.filter(e => e.type === 'settled').length, 2);
  const correction = events.find(e => e.op === 'steer' && e.outcome === 'accepted');
  assert.equal(correction.turn, events.filter(e => e.type === 'settled').at(-1).turn);
  if (messaging) {
    const peer = await thread(ctx, { project: ctx.project, cli: 'claude', message: 'peer' });
    const peerName = peer.sessions[0].name;
    const sent = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'deliver ' + peerName, client_id: 'relay' } });
    assert.equal(sent.status, 202);
    const cards = async () => (await api(ctx, route + '/chat')).body.thread.cards.filter(c => c.text === 'synthetic MCP question');
    await until(async () => (await cards()).length);
    await until(async () => (await current()).turn_ended);
    assert.equal((await cards()).length, 1);
    const saved = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
    assert.equal(saved.events.filter(e => e.type === 'tool_confirmed').length, 1);
  }
  if (full) {
    assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT',
      body: { provider_orders: { researcher: ['claude'] } } })).status, 200);
    const start = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'launch research', client_id: 'research' } });
    assert.equal(start.status, 202);
    await until(() => fs.readFile(path.join(ctx.root, 'reports'), 'utf8').catch(() => ''));
    await until(async () => (await current()).turn_ended);
    const child = Object.values(instance.sessions).find(s => s.role === 'researcher');
    assert.equal(child.transport, 'native');
    assert.equal(child.started_by, lead.name);
    assert.equal(await fs.readFile(path.join(ctx.root, 'reports'), 'utf8'), 'received');
  }
});
