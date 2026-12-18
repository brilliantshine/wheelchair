'use strict';

// A protocol fixture, not a model. Only the original lead uses the installed
// CLI. Each additional process has a PATH containing only this shim.
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const send = packet => console.log(JSON.stringify(packet));
const threadId = randomUUID();
const { ROLE, MARKER, CHECKPOINT } = process.env;
let turn;
const notify = method => send({ method, params: { threadId, turn } });
const finish = () => { turn.status = 'completed'; notify('turn/completed'); };
function call(tool, args) {
  const id = randomUUID();
  send({ id, method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: id, tool, arguments: args } });
}
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { method, params, id, result } = JSON.parse(line);
  const reply = value => send({ id, result: value });
  if (!method) {
    if (!result?.success) process.exit(2);
    finish();
    return;
  }
  if (method === 'initialize') return reply({});
  if (method === 'account/rateLimits/read') return reply({ rateLimits: { limitId: 'codex',
    primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 300 } } });
  if (method === 'configRequirements/read') return reply({ requirements: null });
  if (method === 'config/read') return reply({ config: { features: { hooks: false } } });
  if (method === 'hooks/list') return reply({ data: [] });
  if (method === 'thread/start') return reply({ thread: { id: threadId }, model: params.model });
  if (method !== 'turn/start') return;
  turn = { id: randomUUID(), status: 'inProgress' };
  notify('turn/started');
  reply({ turn });
  const text = params.input[0].text;
  if (ROLE === 'lead') {
    if (process.env.RECORD_REPORT === '1') fs.appendFileSync(CHECKPOINT, text + '\n');
    if (text.includes('Check fixture?') && text.includes('[question ')) fs.appendFileSync(CHECKPOINT, 'question\n');
    return finish();
  }
  if (ROLE === 'worker') {
    return setTimeout(() => call('wheelchair_result', { task: 'fixture', outcome: 'done', summary: MARKER }), 1500);
  }
  if (ROLE !== 'sub-lead') process.exit(3);
  if (text.includes(MARKER)) {
    fs.appendFileSync(CHECKPOINT, 'report\n');
    return call('wheelchair_result', { task: 'build', outcome: 'blocked', summary: 'Fixture receipt ' + MARKER });
  }
  // Request the worker immediately, before the sub-lead's start reply.
  call('wheelchair_worker_start', { task: 'fixture', provider: 'gpt', attempt: 'worker-fixture', title: 'Fixture', brief: 'Synthetic fixture' });
});
