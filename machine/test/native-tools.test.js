'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

test('native lead card profiles retain Linear only for issue-capable modes', async t => {
  const native = require('../lib/native/tools');
  const { Journal } = require('../lib/native/journal');
  const { makeTempSync } = require('../../test-support/run-dir');
  let answer = { sessions: [], linear: { needs: ['summary'] } };
  t.mock.method(global, 'fetch', async () => Response.json(answer));
  for (const mode of ['lead', 'planning-lead', 'lead-docs', 'planning-lead-docs', 'build-lead']) {
    const journal = new Journal(makeTempSync('native-linear-'), { version: 1, name: 'wc-linear', instance: mode, generation: 1 });
    t.after(() => journal.close());
    const call = native.create({ agentTools: mode, env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);
    const list = JSON.parse(await call('turn', 'list', 'wheelchair_session_list', {}));
    if (mode === 'build-lead') assert.equal(Object.hasOwn(list, 'linear'), false);
    else assert.deepEqual(list.linear, answer.linear, mode);
    if (mode === 'lead') {
      answer = { ok: true, linear: 'saved', extra: 'private' };
      assert.deepEqual(JSON.parse(await call('turn', 'issue', 'wheelchair_card', { kind: 'issue', payload: { summary: 'Work' } })), { ok: true, linear: 'saved' });
      answer = { sessions: [], linear: { needs: ['summary'] } };
    }
  }
});

test('project lead posting issue through card CLI is refused by the machine', async () => {
  const { service, temp, start, write } = require('./helpers/service-fixture');
  const env = await service(await temp());
  try {
    await start(env);
    env.instance.sessions['wc-t-lead'].project_lead = true;
    const file = path.join(env.state, 'issue.json');
    await write(file, JSON.stringify({ kind: 'issue', summary: 'Work' }));
    const child = spawn(process.execPath, [path.resolve(__dirname, '../../viewer/app/card.js'), 'issue', file], {
      env: { ...process.env, WHEELCHAIR_MACHINE_URL: `${env.base}/v1/agent/cards`, WHEELCHAIR_SESSION_TOKEN: 'alpha' },
    });
    let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; });
    assert.equal(await new Promise(resolve => child.on('close', resolve)), 1);
    assert.match(stderr, /a project lead can't do that/);
  } finally { await env.close(); }
});
