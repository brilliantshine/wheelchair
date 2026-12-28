'use strict';

// Up to three synthetic paid inputs per selected provider. No project files,
// shell commands, login operations or Wheelchair session tokens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { MachineService } = require('../../machine/service');
const versions = { codex: '0.178.0', pi: '1.10.0', claude: '2.1.348', kimi: '2.10.1', agy: '1.6.0' };
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
async function controls(owners, config, marker) {
  const send = command => owners.command(config, command);
  const events = [];
  async function waitFor(predicate) {
    const deadline = Date.now() + 30000;
    do {
      await owners.relay(config, event => events.push(event));
      const evidence = events.find(predicate);
      if (evidence) return evidence;
      if (events.some(e => ['fault', 'stopped'].includes(e.type))) break;
      await delay(20);
    } while (Date.now() < deadline);
    throw Error('Missing control evidence ' + events.map(e => e.type + (e.status || '')).join(','));
  }
  const prompt = 'List the numbers from 1 to 300 with one number on each line, without tools or commentary.';
  await send({ op: 'submit', id: 'before', text: prompt });
  const { turn } = await waitFor(e => e.type === 'started');
  await assert.rejects(send({ op: 'submit', id: 'busy', text: 'never sent' }), /session busy|input pending/);
  await send({ op: 'interrupt', id: 'cancel', turn });
  const end = await waitFor(e => e.type === 'settled' && e.turn === turn);
  assert.equal(end.status, 'interrupted');
  console.log(config.cli, 'interrupted');
  const steering = (await owners.inspect(config)).capabilities.includes('steer');
  const correction = 'Stop counting. Reply only with the marker ' + marker + '. No tools.';
  await send({ op: 'submit', id: 'next', text: steering ? prompt : correction });
  const next = await waitFor(e => e.type === 'started' && e.turn !== turn);
  if (steering) {
    await waitFor(e => e.type === 'receipt' && e.submit === 'next' && e.outcome === 'accepted');
    await send({ op: 'steer', id: 'correction', turn: next.turn, text: correction });
    await waitFor(e => e.type === 'receipt' && e.submit === 'correction' && e.outcome === 'accepted');
  }
  await waitFor(e => e.type === 'message' && e.digest === hash(marker));
  assert.equal((await waitFor(e => e.type === 'settled' && e.turn !== turn)).status, 'completed');
  console.log(config.cli, steering ? 'correction observed' : 'queued follow-up observed');
}

async function exercise(cli) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'wc-provider-'));
  const env = Object.fromEntries(['HOME', 'USER', 'LANG', 'PATH', 'XDG_RUNTIME_DIR'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  if (cli === 'kimi') env.PATH = path.join(env.HOME, '.kimi-code/bin') + path.delimiter + env.PATH;
  if (cli === 'claude') env.CLAUDE_CONFIG_DIR = path.join(env.HOME, '.wheelchair/accounts/personal');
  const owners = new MachineService({ stateDir: path.join(cwd, 'state') }).nativeOwners;
  let marker = crypto.randomBytes(6).toString('hex');
  const takeover = cli === 'codex' && process.env.WHEELCHAIR_TEST_TAKEOVER === '1';
  const handoff = process.env.WHEELCHAIR_TEST_HANDOFF === '1';
  const report = process.env.WHEELCHAIR_TEST_REPORT === '1';
  const message = process.env.WHEELCHAIR_TEST_MESSAGE === '1';
  const role = process.env.WHEELCHAIR_TEST_ROLE;
  const roleTool = { assistant: 'wheelchair_assistant_consult', 'project-lead': 'wheelchair_project_lead_consult_reply',
    worker: 'wheelchair_result' }[role];
  if (role) assert.ok(['assistant', 'project-lead', 'worker'].includes(role) && !message && !handoff && !report && !takeover
    && !process.env.WHEELCHAIR_TEST_CONTROLS, 'run the role probe separately');
  const args = role === 'worker' ? { task: 'fixture', summary: marker, outcome: 'done' } :
    role === 'assistant' ? { thread: 'example', text: marker } : { request_id: 'fixture', text: marker };
  const tools = role || message || handoff || takeover || process.env.WHEELCHAIR_TEST_TOOLS === '1';
  let conversation, server, history = 0;
  if (tools) {
    env.WHEELCHAIR_SESSION_TOKEN = crypto.randomUUID();
    server = require('node:http').createServer(async (req, res) => {
      const expected = role ? '/v1/agent/' + (role === 'worker' ? 'cards' : role) :
        message ? '/v1/agent/cards' : '/v1/agent/session';
      if (req.headers['x-wheelchair-session-token'] !== env.WHEELCHAIR_SESSION_TOKEN || req.url !== expected) {
        res.writeHead(403).end();
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks).toString();
      if (role) {
        try {
          assert.equal(req.method, 'POST');
          assert.equal(history, 0);
          const value = JSON.parse(body);
          if (role === 'worker') {
            assert.match(value.delivery_id, /^[a-f0-9-]{36}$/);
            delete value.delivery_id;
            assert.deepEqual(value, { kind: 'result', ...args });
          } else assert.deepEqual(value, { ...args, action: role === 'assistant' ? 'consult' : 'consult-reply' });
        } catch { res.writeHead(400).end(); return; }
        history++;
        marker = crypto.randomBytes(6).toString('hex');
        res.end(JSON.stringify({ id: marker }));
        return;
      }
      if (message) {
        let card;
        try { card = JSON.parse(body); } catch {}
        if (req.method !== 'POST' || card?.kind !== 'message' || card.to !== 'wc-test-peer' || card.text !== marker
            || card.asks !== false || !/^[a-f0-9-]{36}$/.test(card.delivery_id) || history !== 0) {
          res.writeHead(400).end();
          return;
        }
        history++;
        marker = crypto.randomBytes(6).toString('hex');
        res.end(JSON.stringify({ id: marker }));
        return;
      }
      if (req.method !== 'POST' || body !== JSON.stringify({ action: 'history' })) {
        res.writeHead(400).end();
        return;
      }
      history++;
      marker = crypto.randomBytes(6).toString('hex');
      res.end(JSON.stringify({ items: [{ text: 'Current marker ' + marker }] }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    env.WHEELCHAIR_MACHINE_ORIGIN = 'http://127.0.0.1:' + server.address().port;
    server.unref();
  }
  const handoffBytes = Number(process.env.WHEELCHAIR_TEST_HANDOFF_BYTES || 200000);
  const intro = 'Synthetic test. The project code is ' + marker + '.\n';
  const ending = '\nAfter confirming this handoff, respond only with the project code from the first page.';
  if (handoff) assert.ok(Number.isSafeInteger(handoffBytes) && handoffBytes >= 16385 && handoffBytes <= 900000);
  const roleFile = path.join(cwd, 'role.md');
  if (role) fs.writeFileSync(roleFile, 'Synthetic ' + role + ' transport test only. Use only the requested local Wheelchair tool.');
  const prompt = role ? 'This is a synthetic loopback test. Call exactly ' + roleTool + ' once with ' +
    JSON.stringify(args) + '. Reply only with the id from its result. Use no other tools or files.' : message ? 'Synthetic local tool test. Call wheelchair_message exactly once with ' +
    JSON.stringify({ to: 'wc-test-peer', text: marker, asks: false }) + '. Return only the id from the tool response. Use no other tools.' : handoff ?
      intro + ' '.repeat(handoffBytes - Buffer.byteLength(intro + ending)) + ending : tools ? 'Fetch a fresh current marker by calling the Wheelchair session history tool (wheelchair_session_history) exactly once now, even if you called it before. Reply with the new marker alone. Do not use any other tools.' : 'Respond with only the marker ' + marker + '. Do not use any tools.';
  const active = process.env.WHEELCHAIR_TEST_CONTROLS === '1';
  assert.ok(!report || (!tools && !active), 'run the final answer probe separately');
  for (const generation of active || handoff || report || message || role ? [1] : [1, 2]) {
    const config = { version: 1, instance: crypto.randomUUID(), thread: 'example', generation,
      name: 'wc-' + cli + '-' + generation, cwd, env, cli, versionString: versions[cli], sandbox: 'read-only',
      conversation, ...(role && { roleFile, role: role === 'worker' ? role : 'lead', agentTools: role,
        ...(role !== 'worker' && { specialRole: role }) }), ...(report && { agentTools: 'researcher' }), ...(tools && !role && generation === 1 && { agentTools: message ? 'messaging' : 'read' }), ...({
        pi: { provider: 'openrouter', model: 'qwen/qwen3.5-9b', sessionDir: cwd, effort: process.env.WHEELCHAIR_TEST_PI_EFFORT },
        agy: { model: 'gemini-4-neon', effort: 'low' }, codex: { model: 'gpt-6.1-sol' },
      }[cli] || {}) };
    try {
      const state = await owners.start(config);
      if (generation === 2) assert.equal(state.conversation, conversation);
      conversation = state.conversation;
      console.log(cli, config.versionString, generation, 'ready');
      if (active) {
        await controls(owners, config, marker);
        continue;
      }
      for (const id of handoff || report || message || role ? ['first'] : generation === 1 ? ['first', 'repeat'] : ['recall']) {
        if (takeover && id === 'repeat') {
          await require('./native-takeover')(owners.owner(config), marker);
          console.log('Verified native UI takeover and return');
        }
        const start = Date.now();
        const input = { op: 'submit', id, text: id === 'recall' ? 'Repeat your last reply verbatim, marker only. No tools.' : tools && id === 'repeat' ? 'The previous marker has expired. ' + prompt : prompt };
        if (handoff) input.context = true;
        await owners.command(config, input);
        await owners.command(config, input);
        const events = [];
        while (!events.some(e => e.type === 'settled')) {
          await owners.relay(config, row => events.push(row));
          const review = await owners.command(config, { op: 'review' });
          if (review.review) {
            if (handoff) assert.fail('unexpected handoff permission request');
            else if (role) assert.equal(review.review.command, 'Wheelchair tool ' + roleTool + '()');
            else if (message) assert.equal(review.review.command, 'Wheelchair tool wheelchair_message()');
            else assert.fail('unexpected history permission request');
            assert.equal(review.review.cwd, cwd);
            await owners.command(config, { op: 'answer', permission: review.review.permission, turn: review.turn,
              decision: 'allow', id: 'approval-' + review.review.permission });
          }
          if (events.some(e => ['stopped', 'fault'].includes(e.type)) || Date.now() - start > (handoff ? 120000 : 60000)) throw Error('provider unavailable');
          await delay(50);
        }
        if (handoff) console.log(cli, 'pages', events.filter(e => e.type === 'handoff_page').map(e => e.page));
        const accepted = events.filter(e => e.type === 'receipt' && e.submit === id && e.outcome === 'accepted');
        assert.equal(accepted.length, 1);
        assert.equal(events.find(e => e.type === 'settled').turn, accepted[0].turn);
        assert.equal(events.find(e => e.type === 'settled').status, 'completed');
        const answer = events.findLast(e => e.type === 'message' && !e.progress && e.turn === accepted[0].turn);
        assert.ok(answer && answer.digest === hash(marker), 'final marker mismatch');
        if (report) {
          const final = events.find(e => e.type === 'settled');
          assert.equal(require('../../machine/lib/native/report').read(owners.owner(config), final), marker);
          assert.ok(!JSON.stringify(events).includes(marker));
        }
        if (handoff) {
          assert.ok(events.some(e => e.type === 'handoff_confirmed' && e.turn === accepted[0].turn));
          assert.ok(!fs.readdirSync(owners.owner(config).directory).some(f => f.endsWith('.handoff')));
        } else if (tools && generation === 1) assert.equal(history, id === 'first' ? 1 : 2, 'missing authenticated tool call');
        console.log(cli, id, 'accepted', Date.parse(accepted[0].at) - start, 'settled', Date.now() - start);
      }
    } finally {
      if (owners.reserved(config.name)) {
        const deadline = Date.now() + 6000;
        while (!await owners.stop(config)) {
          // eslint-disable-next-line no-unsafe-finally -- Unconfirmed cleanup intentionally fails the smoke run.
          if (Date.now() > deadline) throw Error('exit unconfirmed');
          await delay(100);
        }
      }
    }
  }
  server?.close();
  fs.rmSync(cwd, { recursive: true, force: true });
}
const selected = process.argv.slice(3);
assert.ok(process.argv[2] === '--live' && selected.length && selected.every(cli => Object.hasOwn(versions, cli)));
(async () => {
  for (const cli of new Set(selected)) await exercise(cli).catch(error => {
    process.exitCode = 1;
    console.error(cli, error.message);
  });
})();
