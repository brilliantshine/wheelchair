'use strict';
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { MachineService } = require('../service.js');
const leadInput = require('../lib/lead-input');
const connectors = require('../../connectors');
const { makeTemp, makeTempSync } = require('../../test-support/run-dir');
const { Journal } = require('../lib/native/journal');
const nativeTools = require('../lib/native/tools');

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const readyClaude = 'auto mode on\n❯ Try anything\n';
const readyPi = 'escape interrupt · ctrl+c/ctrl+d clear/exit\n─────\n─────\nopenrouter/auto • medium';

async function temp() { return makeTemp('wheelchair-pl-delegation-'); }
async function write(file, data, mode) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, data, { mode }); }
async function port() { const server = http.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const value = server.address().port; await new Promise(resolve => server.close(resolve)); return value; }

async function fakeBin(root, paneText, realGit = false) {
  const bin = path.join(root, 'bin'); const log = path.join(root, 'commands.log'); const pane = path.join(root, 'pane');
  const script = `#!/usr/bin/env bash
set -eu
echo "$(basename "$0") $*" >> "$FAKE_LOG"
case "$(basename "$0"):$1" in
  tmux:capture-pane) cat "$FAKE_PANE" ;;
  tmux:display-message) printf '%s\t1234\t@1\t%%1\t0\n' "\${FAKE_SESSIONS:-wc-leg-del}" ;;
  tmux:list-sessions) if [ -n "\${FAKE_LS_ERR:-}" ]; then printf '%s\\n' "$FAKE_LS_ERR" >&2; exit 1; fi; printf '%s\\n' \${FAKE_SESSIONS:-} ;;
  tmux:load-buffer) cat >> "$FAKE_LOG" ;;
  systemd-run:*) exit 1 ;;
  git:*) if [[ " $* " == *" rev-parse "* ]]; then echo "\${FAKE_GIT_VERSION:-deadbeef}"; fi ;;
  claude:--version) echo claude-test ;;
  codex:--version) echo codex-test ;;
  pi:--version) echo 0.65.0 ;;
  kimi:--version) echo "kimi, version 1.24.0" ;;
  agy:--version) echo "1.5.9" ;;
esac
`;
  for (const name of ['tmux', 'systemd-run', 'systemctl', ...(realGit ? [] : ['git']), 'gh', 'claude', 'codex', 'pi', 'kimi', 'agy', 'tailscale', 'sh']) {
    await write(path.join(bin, name), script, 0o755);
  }
  await write(pane, paneText);
  return { bin, log, pane };
}

async function hubServer({ status = 200, answer = { ok: true } } = {}) {
  const calls = [];
  let current = status;
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', c => { body += c; });
    request.on('end', () => {
      let parsed = {};
      try { parsed = JSON.parse(body || '{}'); } catch {}
      calls.push({ url: request.url, method: request.method, body: parsed, rawBody: body });
      response.writeHead(current, { 'content-type': 'application/json' });
      response.end(JSON.stringify(typeof answer === 'function' ? answer(request, parsed) : answer));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    setStatus: value => { current = value; },
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

async function service(root, options = {}) {
  const fake = await fakeBin(root, options.pane || readyClaude, options.realGit);
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ agent_transport: 'terminal', secret_file: secret, host: '127.0.0.1', port: listen, ...(options.config || {}) }));
  const prior = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG, FAKE_PANE: process.env.FAKE_PANE };
  process.env.PATH = `${fake.bin}:${prior.PATH}`;
  process.env.FAKE_LOG = fake.log;
  process.env.FAKE_PANE = fake.pane;
  const instance = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: listen });
  try { await instance.listen(); } catch (error) { Object.assign(process.env, prior); throw error; }
  return {
    instance, state, fake, base: `http://127.0.0.1:${listen}`,
    async close() {
      while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()]);
      await new Promise(resolve => instance.server.close(resolve));
      Object.assign(process.env, prior);
    },
  };
}

async function api(env, method, endpoint, body, headers = {}) {
  const response = await fetch(`${env.base}${endpoint}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', ...options });
  if (!options.allowFailure) assert.equal(result.status, 0, result.stderr);
  return result;
}

async function localRepo(root, name = 'project', branch = 'main') {
  const origin = path.join(root, `${name}-origin.git`);
  const repo = path.join(root, name);
  git(['init', '--bare', `--initial-branch=${branch}`, origin]);
  git(['clone', origin, repo]);
  git(['-C', repo, 'config', 'user.name', 'Machine test']);
  git(['-C', repo, 'config', 'user.email', 'machine-test@example.test']);
  await write(path.join(repo, 'README.md'), 'base\n');
  git(['-C', repo, 'add', 'README.md']);
  git(['-C', repo, 'commit', '-m', 'base']);
  git(['-C', repo, 'push', '-u', 'origin', branch]);
  return repo;
}

function leadBody(repo, threadId, extras = {}) {
  return {
    role: 'lead',
    cli: 'claude',
    thread_id: threadId,
    token: `${threadId}-token`,
    project: 'project',
    project_machine: 'local',
    project_dir: repo,
    project_lead: true,
    prompt_role: 'project-lead',
    ...extras,
  };
}

function seedEnrolledLead(env, { name = 'wc-pl-lead', threadId = 'pl', token = 'tok-pl', protocol = 2, cli = 'claude' } = {}) {
  const session = {
    name,
    role: 'lead',
    cli,
    account: 'default',
    account_dir: null,
    thread_id: threadId,
    token,
    project_lead: true,
    follow_update_protocol: protocol,
    session_instance: `${name}-inst-1`,
    pane_generation: 1,
    status: 'ready',
    worktree: env.state,
    lead_input: { enrolled: true, active_turn_id: null, receipts: {}, pending_candidates: {} },
  };
  env.instance.sessions[name] = session;
  return session;
}

// 1. /v1/status and a new project-lead session report follow_update_protocol: 2
test('1. /v1/status and a new project-lead session report follow_update_protocol: 2', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true, pane: readyClaude });
  try {
    const statusRes = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.follow_update_protocol, 2);

    const repo = await localRepo(root);
    const started = await api(env, 'POST', '/v1/sessions', leadBody(repo, 'pl-v2'), hubHeader);
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(started.body.follow_update_protocol, 2);
  } finally { await env.close(); }
});

// 2. plain follow submit accepted on a v1 and a v2 session; delegated submit refused on a v1 session
test('2. plain follow submit accepted on v1 and v2 sessions; delegated submit refused on v1 session', async () => {
  const root = await temp();
  const env = await service(root, { pane: readyClaude });
  try {
    const v1 = seedEnrolledLead(env, { name: 'wc-v1-lead', threadId: 'v1', token: 'tok-v1', protocol: 1, cli: 'claude' });
    v1.status = 'stopped';
    const v2 = seedEnrolledLead(env, { name: 'wc-v2-lead', threadId: 'v2', token: 'tok-v2', protocol: 2, cli: 'claude' });
    v2.status = 'stopped';

    // Plain follow on v1: passes protocol gate (returns 200 no_effect because stopped, not 409)
    const plainV1 = await api(env, 'POST', '/v1/lead-input/wc-v1-lead/submit', {
      id: 'sub-plain-v1', kind: 'follow_update', intent: 'ordinary',
      text: '[wc:follow-update sub-plain-v1]\nhello',
      session_instance: v1.session_instance, pane_generation: 1, account: 'default',
    }, hubHeader);
    assert.equal(plainV1.status, 200, JSON.stringify(plainV1.body));

    // Plain follow on v2: passes protocol gate
    const plainV2 = await api(env, 'POST', '/v1/lead-input/wc-v2-lead/submit', {
      id: 'sub-plain-v2', kind: 'follow_update', intent: 'ordinary',
      text: '[wc:follow-update sub-plain-v2]\nhello',
      session_instance: v2.session_instance, pane_generation: 1, account: 'default',
    }, hubHeader);
    assert.equal(plainV2.status, 200, JSON.stringify(plainV2.body));

    // Delegated follow on v1 (enrolled): refused with 409
    const delV1 = await api(env, 'POST', '/v1/lead-input/wc-v1-lead/submit', {
      id: 'sub-del-v1', kind: 'follow_update', intent: 'ordinary', follow_update_delegated: true,
      text: '[wc:follow-update sub-del-v1]\nhello',
      session_instance: v1.session_instance, pane_generation: 1, account: 'default',
    }, hubHeader);
    assert.equal(delV1.status, 409);
    assert.match(delV1.body.error, /v2/i);

    // Delegated follow on legacy v1 session: refused with 409
    env.instance.sessions['wc-leg-v1'] = {
      name: 'wc-leg-v1', role: 'lead', cli: 'pi', account: 'default',
      thread_id: 'legv1', token: 'tok-legv1', project_lead: true,
      follow_update_protocol: 1, session_instance: 'leg-inst-1', pane_generation: 1, status: 'ready',
    };
    const legDelV1 = await api(env, 'POST', '/v1/sessions/wc-leg-v1/submit', {
      submit_id: 'leg-del-v1', follow_update: true, follow_update_delegated: true,
      text: '[wc:follow-update leg-del-v1]\nhello',
      session_instance: 'leg-inst-1', pane_generation: 1, account: 'default',
    }, hubHeader);
    assert.equal(legDelV1.status, 409);
    assert.match(legDelV1.body.error, /v2/i);
  } finally { await env.close(); }
});

// 3. enrolled receipt stores the delegated flag, keeps it on retry, 409 on a conflicting flag
test('3. enrolled receipt stores follow_update_delegated, keeps it on retry, and returns 409 on conflict', async () => {
  const root = await temp();
  const env = await service(root, { pane: readyClaude });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-enr-del', threadId: 'enr', token: 'tok-enr', protocol: 2, cli: 'claude' });
    s.status = 'stopped';

    const body = {
      id: 'sub-1', kind: 'follow_update', intent: 'ordinary', follow_update_delegated: true,
      text: '[wc:follow-update sub-1]\nhello',
      session_instance: s.session_instance, pane_generation: 1, account: 'default',
    };
    const first = await api(env, 'POST', '/v1/lead-input/wc-enr-del/submit', body, hubHeader);
    assert.equal(first.status, 200);
    assert.equal(s.lead_input.receipts['sub-1'].follow_update_delegated, true);

    // Same-id retry preserves it
    const retry = await api(env, 'POST', '/v1/lead-input/wc-enr-del/submit', body, hubHeader);
    assert.equal(retry.status, 200);
    assert.equal(s.lead_input.receipts['sub-1'].follow_update_delegated, true);

    // Conflicting flag -> 409
    const conflict = await api(env, 'POST', '/v1/lead-input/wc-enr-del/submit', {
      ...body, follow_update_delegated: false,
    }, hubHeader);
    assert.equal(conflict.status, 409);
  } finally { await env.close(); }
});

// 4. legacy receipt: stores delegated flag, keeps it on retry, 409 on conflicting flag
test('4. legacy receipt stores follow_update_delegated, keeps it on duplicate, and returns 409 on conflict', async () => {
  const root = await temp();
  const env = await service(root, { pane: readyPi });
  const priorFakeSessions = process.env.FAKE_SESSIONS;
  process.env.FAKE_SESSIONS = 'wc-leg-del';
  try {
    const transcript = path.join(root, 'pi-transcript.jsonl');
    await write(transcript, '');
    const s = {
      name: 'wc-leg-del', role: 'lead', cli: 'pi', account: 'default',
      thread_id: 'leg', token: 'tok-leg', project_lead: true,
      follow_update_protocol: 2, session_instance: 'leg-inst', pane_generation: 1,
      status: 'ready', worktree: root, source_transcript: transcript,
    };
    env.instance.sessions[s.name] = s;

    const body = {
      submit_id: 'leg-sub-1', follow_update: true, follow_update_delegated: true,
      text: '[wc:follow-update leg-sub-1]\nhello',
      session_instance: s.session_instance, pane_generation: 1, account: 'default',
    };
    const first = await api(env, 'POST', `/v1/sessions/${s.name}/submit`, body, hubHeader);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(s.follow_updates['leg-sub-1'].follow_update_delegated, true);

    const dup = await api(env, 'POST', `/v1/sessions/${s.name}/submit`, body, hubHeader);
    assert.equal(dup.status, 200);
    assert.equal(dup.body.id, 'leg-sub-1');
    assert.equal(s.follow_updates['leg-sub-1'].follow_update_delegated, true);

    const conflict = await api(env, 'POST', `/v1/sessions/${s.name}/submit`, {
      ...body, follow_update_delegated: false,
    }, hubHeader);
    assert.equal(conflict.status, 409);
  } finally {
    if (priorFakeSessions === undefined) delete process.env.FAKE_SESSIONS;
    else process.env.FAKE_SESSIONS = priorFakeSessions;
    await env.close();
  }
});

// 5. legacy delegated receipt with only a queued attachment stays read-only; after transcript consumption becomes delegated
test('5. legacy delegated receipt with queued attachment stays read-only until transcript consumption', async () => {
  const root = await temp();
  const env = await service(root, { pane: readyClaude });
  try {
    const transcript = path.join(root, 'claude-transcript.jsonl');
    const text = '[wc:follow-update leg-q]\nhello';
    await write(transcript, '');
    const s = {
      name: 'wc-leg-q', role: 'lead', cli: 'claude', account: 'default',
      thread_id: 'legq', token: 'tok-legq', project_lead: true,
      follow_update_protocol: 2, session_instance: 'legq-inst', pane_generation: 1,
      status: 'ready', worktree: root, source_transcript: transcript,
    };
    s.follow_updates = {
      'leg-q': {
        id: 'leg-q',
        follow_update_delegated: true,
        state: 'uncertain',
        fenced: true,
        turn_ended: false,
        text,
        boundary: { kind: 'file', file: transcript, offset: 0 },
      },
    };
    env.instance.sessions[s.name] = s;

    // Seed a queued_command only (no inline consumption)
    await write(transcript, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: text }) + '\n');
    const adapters = require('../../connectors');
    const claudeAdapter = adapters.machine('claude');
    const origEvidence = claudeAdapter.leadInputEvidence;
    claudeAdapter.leadInputEvidence = async () => ({
      disposition: 'queued',
      transcript_record: { type: 'queued_command', offset: 0 },
    });
    try {
      const evQueued = await env.instance.checkFollowUpdateEvidence(s, s.follow_updates['leg-q'], claudeAdapter);
      assert.equal(evQueued.consumed, false);
      const fenceQueued = await leadInput.followUpdateFenceMode(s, {
        service: env.instance,
        adapters: { claude: claudeAdapter },
        defaultAccount: () => 'default',
      });
      assert.equal(fenceQueued.mode, 'read-only');
      assert.equal(fenceQueued.submit_id, 'leg-q');

      // Now transcript shows actual consumption
      claudeAdapter.leadInputEvidence = async () => ({
        disposition: 'accepted',
        turn_state: 'active',
        turn_id: 'turn-1',
        transcript_record: { type: 'user', offset: 120 },
      });
      claudeAdapter.leadInputTurn = async () => ({ turn_state: 'active' });
      const fenceConsumed = await leadInput.followUpdateFenceMode(s, {
        service: env.instance,
        adapters: { claude: claudeAdapter },
        defaultAccount: () => 'default',
      });
      assert.equal(fenceConsumed.mode, 'delegated');
      assert.equal(fenceConsumed.submit_id, 'leg-q');
      assert.equal(s.follow_updates['leg-q'].state, 'consumed');
    } finally {
      claudeAdapter.leadInputEvidence = origEvidence;
    }
  } finally { await env.close(); }
});

// 6. fence mode: none / read-only (non-delegated receipt, two receipts, recovery stop) / delegated (sole consumed delegated receipt) / pending delegated receipt settled by the synchronous evidence check
test('6. followUpdateFenceMode handles none, read-only variants, delegated, and synchronous settlement', async () => {
  const root = await temp();
  const env = await service(root, { pane: readyClaude });
  try {
    // none
    const s = seedEnrolledLead(env, { name: 'wc-fm', threadId: 'fm', token: 'tok-fm', protocol: 2 });
    assert.deepEqual(await leadInput.followUpdateFenceMode(s), { mode: 'none', submit_id: null });

    // non-delegated receipt -> read-only
    s.lead_input.receipts['r1'] = {
      id: 'r1', kind: 'follow_update', follow_update_delegated: false,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 10 },
    };
    assert.deepEqual(await leadInput.followUpdateFenceMode(s), { mode: 'read-only', submit_id: 'r1' });

    // two receipts -> read-only
    s.lead_input.receipts['r1'].follow_update_delegated = true;
    s.lead_input.receipts['r2'] = {
      id: 'r2', kind: 'follow_update', follow_update_delegated: true,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 20 },
    };
    assert.equal((await leadInput.followUpdateFenceMode(s)).mode, 'read-only');

    // sole consumed delegated receipt -> delegated
    delete s.lead_input.receipts['r2'];
    assert.deepEqual(await leadInput.followUpdateFenceMode(s), { mode: 'delegated', submit_id: 'r1' });

    // recovery stop -> read-only
    s.follow_update_recovery_stop = { submit_id: 'r1' };
    assert.deepEqual(await leadInput.followUpdateFenceMode(s), { mode: 'read-only', submit_id: 'r1' });
    delete s.follow_update_recovery_stop;

    // pending delegated receipt settled by synchronous evidence check
    const transcript = path.join(root, 'fm-transcript.jsonl');
    await write(transcript, '');
    s.lead_input.receipts = {
      'r-pend': {
        id: 'r-pend', kind: 'follow_update', follow_update_delegated: true,
        disposition: 'pending', turn_state: null, boundary: { kind: 'file', file: transcript, offset: 0 },
        session_instance: s.session_instance, pane_generation: 1, account: 'default',
      },
    };
    const fakeAdapter = {
      leadInputEvidence: async () => ({
        disposition: 'accepted',
        turn_id: 'turn-sync',
        turn_state: 'active',
        transcript_record: { type: 'user', offset: 42 },
      }),
      leadInputTurn: async () => ({ turn_state: 'active' }),
    };
    const settled = await leadInput.followUpdateFenceMode(s, {
      service: env.instance,
      adapters: { claude: fakeAdapter },
      defaultAccount: () => 'default',
    });
    assert.deepEqual(settled, { mode: 'delegated', submit_id: 'r-pend' });
  } finally { await env.close(); }
});

// 7. caller-supplied follow_update_submit_id is stripped in none and read-only modes and replaced in delegated mode on both /v1/agent/project-lead and /v1/agent/cards
test('7. caller-supplied follow_update_submit_id is stripped in none/read-only and stamped in delegated mode', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-strip', threadId: 'strip', token: 'tok-strip', protocol: 2 });

    // none mode: stripped on /v1/agent/project-lead and /v1/agent/cards
    await api(env, 'POST', '/v1/agent/project-lead', { action: 'threads', follow_update_submit_id: 'spoofed' }, { 'x-wheelchair-session-token': s.token });
    await api(env, 'POST', '/v1/agent/cards', { kind: 'question', question: 'q?', follow_update_submit_id: 'spoofed' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(hub.calls[0].body.follow_update_submit_id, undefined);
    assert.equal(hub.calls[1].body.follow_update_submit_id, undefined);

    // read-only mode: stripped on /v1/agent/project-lead (cards returns 403)
    s.lead_input.receipts['ro-1'] = {
      id: 'ro-1', kind: 'follow_update', follow_update_delegated: false,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
    };
    await api(env, 'POST', '/v1/agent/project-lead', { action: 'threads', follow_update_submit_id: 'spoofed' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(hub.calls[2].body.follow_update_submit_id, undefined);

    // delegated mode: replaced with fence.submit_id on both routes
    s.lead_input.receipts = {
      'del-1': {
        id: 'del-1', kind: 'follow_update', follow_update_delegated: true,
        disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
      },
    };
    await api(env, 'POST', '/v1/agent/project-lead', { action: 'schedule-quiet', follow_update_submit_id: 'spoofed' }, { 'x-wheelchair-session-token': s.token });
    await api(env, 'POST', '/v1/agent/cards', { kind: 'question', question: 'q?', follow_update_submit_id: 'spoofed' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(hub.calls[3].body.action, 'schedule-quiet');
    assert.equal(hub.calls[3].body.follow_update_submit_id, 'del-1');
    assert.equal(hub.calls[4].body.follow_update_submit_id, 'del-1');
  } finally { await env.close(); await hub.close(); }
});

// 8. read-only allowlist permits delegations and memory, refuses message; delegated mode refuses consult-reply
test('8. read-only allowlist permits delegations and memory, refuses message; delegated refuses consult-reply', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-allow', threadId: 'allow', token: 'tok-allow', protocol: 2 });
    s.lead_input.receipts['ro'] = {
      id: 'ro', kind: 'follow_update', follow_update_delegated: false,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
    };

    for (const action of ['delegations', 'memory']) {
      const res = await api(env, 'POST', '/v1/agent/project-lead', { action }, { 'x-wheelchair-session-token': s.token });
      assert.equal(res.status, 200, action);
    }
    const msgRes = await api(env, 'POST', '/v1/agent/project-lead', { action: 'message', thread: 't2', text: 'hi' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(msgRes.status, 403);

    // Delegated mode: refuses consult-reply
    s.lead_input.receipts['ro'].follow_update_delegated = true;
    const consultRes = await api(env, 'POST', '/v1/agent/project-lead', { action: 'consult-reply', text: 'ok' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(consultRes.status, 403);
  } finally { await env.close(); await hub.close(); }
});

// 9. delegated cards: question relayed synchronously with the stamped id; file refused; hub down -> 503 and nothing spooled
test('9. delegated cards relay question synchronously with stamped id, refuse file, and 503 without spooling when hub is down', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-cards', threadId: 'cards', token: 'tok-cards', protocol: 2 });
    s.lead_input.receipts['del-c'] = {
      id: 'del-c', kind: 'follow_update', follow_update_delegated: true,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
    };

    const qRes = await api(env, 'POST', '/v1/agent/cards', { kind: 'question', question: 'Need input?' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(qRes.status, 200);
    assert.equal(hub.calls[0].body.follow_update_submit_id, 'del-c');

    for (const kind of ['file', 'image']) {
      for (const status of [200, 503]) {
        hub.setStatus(status);
        const before = hub.calls.length;
        const res = await api(env, 'POST', '/v1/agent/cards', { kind, title: 'f', path: path.join(root, 'x.txt') }, { 'x-wheelchair-session-token': s.token });
        assert.equal(res.status, 403, kind);
        assert.equal(hub.calls.length, before);
        const spooled = await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => []);
        assert.equal(spooled.length, 0);
      }
    }

    // Hub down -> 503 and nothing spooled
    hub.setStatus(503);
    const downRes = await api(env, 'POST', '/v1/agent/cards', { kind: 'needs', text: 'Need help' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(downRes.status, 503);
    const spoolDir = path.join(env.state, 'spool', 'cards');
    const spooled = await fs.readdir(spoolDir).catch(() => []);
    assert.equal(spooled.filter(f => f.endsWith('.json')).length, 0);
  } finally { await env.close(); await hub.close(); }
});

// 10. /v1/agent/session: project lead list allowed in any mode; start allowed with fence none, 403 during a follow-update turn
test('10. /v1/agent/session allows list in any mode, allows start with fence none, and blocks start/stop during follow-update turn', async () => {
  const root = await temp();
  const hub = await hubServer({ answer: { ok: true, sessions: [] } });
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-sess', threadId: 'sess', token: 'tok-sess', protocol: 2 });

    // Fence none: list and start both allowed
    assert.equal((await api(env, 'POST', '/v1/agent/session', { action: 'list' }, { 'x-wheelchair-session-token': s.token })).status, 200);
    assert.equal((await api(env, 'POST', '/v1/agent/session', { action: 'start', role: 'researcher' }, { 'x-wheelchair-session-token': s.token })).status, 200);

    // Fence delegated: list allowed, start & stop -> 403
    s.lead_input.receipts['del-s'] = {
      id: 'del-s', kind: 'follow_update', follow_update_delegated: true,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
    };
    assert.equal((await api(env, 'POST', '/v1/agent/session', { action: 'list' }, { 'x-wheelchair-session-token': s.token })).status, 200);
    const startBlocked = await api(env, 'POST', '/v1/agent/session', { action: 'start', role: 'researcher' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(startBlocked.status, 403);
    assert.equal(startBlocked.body.error, 'cannot start or stop helpers during a follow-update turn');
    const stopBlocked = await api(env, 'POST', '/v1/agent/session', { action: 'stop', name: 'x' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(stopBlocked.status, 403);
  } finally { await env.close(); await hub.close(); }
});

// 11. project_lead_helper agent may call only /v1/agent/hooks
test('11. project_lead_helper agent may call only /v1/agent/hooks', async () => {
  const root = await temp();
  const env = await service(root, { pane: readyClaude });
  try {
    env.instance.sessions['wc-pl-helper'] = {
      name: 'wc-pl-helper', role: 'researcher', cli: 'claude', account: 'default',
      thread_id: 'plh', token: 'tok-helper', project_lead_helper: true,
      session_instance: 'plh-inst', pane_generation: 1, status: 'ready', worktree: root,
    };
    const hooksRes = await api(env, 'POST', '/v1/agent/hooks', {}, { 'x-wheelchair-session-token': 'tok-helper' });
    assert.equal(hooksRes.status, 202);
    for (const route of ['/v1/agent/cards', '/v1/agent/project-lead', '/v1/agent/session', '/v1/agent/git', '/v1/agent/tools', '/v1/agent/assistant']) {
      const res = await api(env, 'POST', route, {}, { 'x-wheelchair-session-token': 'tok-helper' });
      assert.equal(res.status, 403, route);
    }
  } finally { await env.close(); }
});

// 12. helper single-repo and multi-repo launch borrow the project-lead folder, created_worktree: false, persisted project_lead_helper, and stop does not remove the folder
test('12. helper single-repo and multi-repo launch borrow project-lead folder with created_worktree: false and stop preserves it', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true, pane: readyClaude });
  try {
    const repo = await localRepo(root, 'single');
    const leadStart = await api(env, 'POST', '/v1/sessions', leadBody(repo, 'pl-help-1'), hubHeader);
    assert.equal(leadStart.status, 201, JSON.stringify(leadStart.body));

    const helperStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-pl-help-1-researcher-1',
      role: 'researcher',
      cli: 'claude',
      thread_id: 'pl-help-1',
      token: 'tok-h1',
      project_lead_helper: true,
      project_machine: 'local',
      project_dir: repo,
      codex_mode: 'sandboxed',
    }, hubHeader);
    assert.equal(helperStart.status, 201, JSON.stringify(helperStart.body));
    assert.equal(helperStart.body.worktree, leadStart.body.worktree);
    assert.equal(helperStart.body.created_worktree, false);
    assert.equal(env.instance.sessions['wc-pl-help-1-researcher-1'].project_lead_helper, true);
    assert.equal(env.instance.sessions['wc-pl-help-1-researcher-1'].created_worktree, false);

    // Prompt mentions read-only copy
    const prompt = await fs.readFile(path.join(env.state, 'prompts', 'wc-pl-help-1-researcher-1.md'), 'utf8');
    assert.match(prompt, new RegExp(leadStart.body.worktree.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    // Stop does not remove the borrowed folder
    await api(env, 'DELETE', '/v1/sessions/wc-pl-help-1-researcher-1', undefined, hubHeader);
    const stat = await fs.stat(leadStart.body.worktree);
    assert.equal(stat.isDirectory(), true);

    // Multi-repo helper launch
    const repoA = await localRepo(root, 'repo-a');
    const repoB = await localRepo(root, 'repo-b');
    const multiSpec = {
      id: 'm1',
      primary: 'a',
      repos: [{ alias: 'a', path: repoA }, { alias: 'b', path: repoB }],
    };
    const multiLead = await api(env, 'POST', '/v1/sessions', leadBody(repoA, 'pl-help-m', { multi_repo: multiSpec }), hubHeader);
    assert.equal(multiLead.status, 201, JSON.stringify(multiLead.body));

    const multiHelper = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-pl-help-m-researcher-1',
      role: 'researcher',
      cli: 'claude',
      thread_id: 'pl-help-m',
      token: 'tok-hm',
      project_lead_helper: true,
      project_machine: 'local',
      project_dir: repoA,
      multi_repo: multiSpec,
      codex_mode: 'sandboxed',
    }, hubHeader);
    assert.equal(multiHelper.status, 201, JSON.stringify(multiHelper.body));
    assert.equal(multiHelper.body.worktree, multiLead.body.worktree);
    assert.equal(multiHelper.body.created_worktree, false);
    assert.equal(env.instance.sessions['wc-pl-help-m-researcher-1'].repos, undefined);
  } finally { await env.close(); }
});

// 13. helper gets no project tools / .mcp.json
test('13. helper gets no project tools or .mcp.json', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true, pane: readyClaude });
  try {
    const repo = await localRepo(root, 'tools-repo');
    await write(path.join(repo, '.mcp.json'), JSON.stringify({ mcpServers: { demo: { command: 'echo', args: ['hi'] } } }));
    git(['-C', repo, 'add', '.mcp.json']);
    git(['-C', repo, 'commit', '-m', 'add mcp']);
    git(['-C', repo, 'push', 'origin', 'main']);

    const lead = await api(env, 'POST', '/v1/sessions', leadBody(repo, 'pl-tools'), hubHeader);
    assert.equal(lead.status, 201);

    const helper = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-pl-tools-r1',
      role: 'researcher',
      cli: 'claude',
      thread_id: 'pl-tools',
      token: 'tok-ht',
      project_lead_helper: true,
      project_machine: 'local',
      project_dir: repo,
      codex_mode: 'sandboxed',
    }, hubHeader);
    assert.equal(helper.status, 201);
    const mcpFile = path.join(env.state, 'settings', 'wc-pl-tools-r1.mcp.json');
    await assert.rejects(() => fs.stat(mcpFile));
    const settings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', 'wc-pl-tools-r1.json'), 'utf8'));
    assert.equal(settings.enableAllProjectMcpServers, undefined);
  } finally { await env.close(); }
});

// 14. claude, pi, codex helper argv carry the read-only flags; kimi and agy are refused with the 400 message
test('14. claude, pi, codex helper argv carry read-only flags; kimi and agy refuse with 400', async () => {
  const root = await temp();
  try {
    const stateDir = path.join(root, 'state');
    const promptPath = path.join(root, 'prompt.md');
    await write(promptPath, 'Role: researcher');
    const baseInput = { role: 'researcher', project_lead_helper: true };
    const baseSession = {
      name: 'wc-h-1', role: 'researcher', project_lead_helper: true,
      codex_mode: 'sandboxed', permission_mode: 'auto', cli_session_id: crypto.randomUUID(),
    };

    const claude = connectors.machine('claude');
    const claudeBuilt = claude.command(baseInput, { ...baseSession, cli: 'claude' }, root, { stateDir, promptPath, tools: false });
    assert.ok(claudeBuilt.argv.includes('--permission-mode') && claudeBuilt.argv[claudeBuilt.argv.indexOf('--permission-mode') + 1] === 'dontAsk');
    assert.ok(claudeBuilt.argv.includes('--tools') && claudeBuilt.argv[claudeBuilt.argv.indexOf('--tools') + 1] === 'Read,Grep,Glob,WebFetch,WebSearch');
    assert.ok(claudeBuilt.argv.includes('--setting-sources') && claudeBuilt.argv[claudeBuilt.argv.indexOf('--setting-sources') + 1] === 'user');
    assert.ok(claudeBuilt.argv.includes('--strict-mcp-config'));
    assert.ok(claudeBuilt.argv.includes('--disallowedTools'));
    assert.equal(claude.readyText({ ...baseSession, cli: 'claude' }, 'dontAsk mode\n❯ \n'), true);

    const pi = connectors.machine('pi');
    const piBuilt = pi.command(baseInput, { ...baseSession, cli: 'pi' }, root, { stateDir, promptPath, tools: false });
    assert.ok(piBuilt.argv.includes('--no-approve'));
    assert.ok(piBuilt.argv.includes('--tools') && piBuilt.argv[piBuilt.argv.indexOf('--tools') + 1] === 'read,grep,find,ls');

    const codex = connectors.machine('codex');
    const codexBuilt = codex.command(baseInput, { ...baseSession, cli: 'codex' }, root, { stateDir, promptPath, tools: false });
    assert.equal(codexBuilt.argv[1], '-s');
    assert.equal(codexBuilt.argv[2], 'read-only');
    assert.equal(codexBuilt.argv[3], '-a');
    assert.equal(codexBuilt.argv[4], 'never');

    for (const cli of ['kimi', 'agy']) {
      const adapter = connectors.machine(cli);
      assert.throws(
        () => adapter.command(baseInput, { ...baseSession, cli }, root, { stateDir, promptPath, tools: false }),
        err => err.status === 400 && err.message === 'project-chat researcher helpers require a provider with enforced read-only mode (codex, claude, or openrouter)',
      );
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('schedule conflict fields relay unchanged to the agent', async () => {
  const root = await temp();
  const conflict = { error: 'changed', schedule: { revision: 2 }, handoffs: [{ delegation_id: 'h' }] };
  const hub = await hubServer({ status: 409, answer: conflict });
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-conflict', threadId: 'conflict', token: 'tok-conflict', protocol: 2 });
    const result = await api(env, 'POST', '/v1/agent/project-lead', { action: 'schedule-cancel', schedule_id: 's', handoffs: [] }, { 'x-wheelchair-session-token': s.token });
    assert.equal(result.status, 409); assert.deepEqual(result.body, conflict);
  } finally { await env.close(); await hub.close(); }
});

// Native project-lead tools: the escalation card, the bounded overview read and the six project actions.
function nativeLead(t, env = {}, mode = 'project-lead') {
  const journal = new Journal(makeTempSync('native-pl-tools-'), { version: 1, name: 'wc-pl-native-lead', instance: 'one', generation: 1 });
  t.after(() => journal.close());
  return nativeTools.create({ agentTools: mode, env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok', ...env } },
    journal, new AbortController().signal);
}

function mockFetch(t, answer) {
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const [status, value] = answer(body);
    return Response.json(value, { status });
  });
  return calls;
}

const plQuestion = { fits: 'Fits the followed thread', question: 'Ship the fix now?', leaning: 'a', why: 'The build passed',
  options: [{ id: 'a', label: 'Ship it', consequence: 'Merges now' }, { id: 'b', label: 'Wait', consequence: 'Holds the merge' }] };
const plClose = card => ({ card, note: 'Settled in chat' });

test('native project-lead tools list wheelchair_card with exactly four kinds; other profiles do not gain it', () => {
  const { available } = nativeTools;
  const card = available('project-lead').find(s => s.name === 'wheelchair_card');
  assert.ok(card, 'project-lead missing wheelchair_card');
  assert.deepEqual(card.inputSchema.properties.kind.enum, ['question', 'needs', 'resolve', 'retract']);
  assert.deepEqual(card.inputSchema.required, ['kind', 'payload']);
  assert.equal(card.description, 'Post a question or needs card in your project chat, or resolve or retract one of its open cards. Pass kind and the card JSON in payload.');
  for (const mode of ['assistant', 'worker', 'mapper', 'designer', 'sub-lead', 'build-lead', 'researcher', 'verifier', 'messaging', 'read']) {
    assert.ok(!available(mode).some(s => s.name === 'wheelchair_card'), mode + ' gained wheelchair_card');
  }
  const leadCard = available('lead').find(s => s.name === 'wheelchair_card');
  assert.deepEqual(leadCard.inputSchema.properties.kind.enum, ['done', 'post_verify', 'package_done', 'idea', 'offer', 'deferred', 'needs', 'stub', 'progress', 'check', 'artifact', 'diagram', 'lesson', 'title', 'resolve', 'retract', 'issue']);
  assert.match(leadCard.description, /^Post a Wheelchair lead card/);
});

test('native project-lead wheelchair_card rejects other kinds and machine-owned fields locally with no network request', async t => {
  const calls = mockFetch(t, () => [200, { id: 'x' }]);
  const pl = nativeLead(t);
  for (const kind of ['done', 'stub', 'title', 'file', 'progress', 'lesson', 'issue']) {
    const result = JSON.parse(await pl('t', 'k-' + kind, 'wheelchair_card', { kind, payload: { title: 'x' } }));
    assert.deepEqual(result, { ok: false, status: 'refused', reason: 'a project lead may only post question, needs, resolve or retract cards' }, kind);
  }
  for (const field of ['thread_id', 'follow_update_submit_id', 'delivery_id']) {
    const result = JSON.parse(await pl('t', 'f-' + field, 'wheelchair_card', { kind: 'needs', payload: { title: 'Need input', body: 'Pick one', [field]: 'forged' } }));
    assert.deepEqual(result, { ok: false, status: 'refused', reason: 'Invalid needs card.' });
  }
  assert.equal(calls.length, 0);
});

test('native project-lead wheelchair_card reports posted, queued, resolved, retracted, already-recorded and unconfirmed only from the answer', async t => {
  let reply;
  const calls = mockFetch(t, body => reply(body));
  const pl = nativeLead(t);
  const call = async (id, kind, payload) => JSON.parse(await pl('t', id, 'wheelchair_card', { kind, payload }));
  const sentId = () => calls.at(-1).body.delivery_id;

  reply = () => [202, { id: 'q-1' }];
  assert.deepEqual(await call('c1', 'question', plQuestion), { ok: true, status: 'posted', id: 'q-1' });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/cards');
  assert.equal(calls.at(-1).body.kind, 'question');
  assert.equal(calls.at(-1).body.question, 'Ship the fix now?');
  assert.match(sentId(), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(calls.at(-1).body.thread_id, undefined);
  assert.equal(calls.at(-1).body.follow_update_submit_id, undefined);

  // The machine spools with { ok, spooled, id: delivery_id } (machine/service.js /v1/agent/cards).
  reply = body => [202, { ok: true, spooled: true, id: body.delivery_id }];
  assert.deepEqual(await call('c2', 'needs', { title: 'Need a key', body: 'Add the token' }), { ok: true, status: 'queued', id: sentId() });
  assert.deepEqual(await call('c3', 'resolve', plClose('q-2')), { ok: true, status: 'queued', card: 'q-2', delivery_id: sentId() });
  assert.deepEqual(await call('c4', 'retract', plClose('q-2')), { ok: true, status: 'queued', card: 'q-2', delivery_id: sentId() });

  // The hub's own close answers (viewer/app/cards.js acceptCard).
  reply = body => [202, { ok: true, resolved: body.card }];
  assert.deepEqual(await call('c5', 'resolve', plClose('q-1')), { ok: true, status: 'resolved', card: 'q-1' });
  reply = body => [202, { ok: true, retracted: body.card }];
  assert.deepEqual(await call('c6', 'retract', plClose('n-1')), { ok: true, status: 'retracted', card: 'n-1' });
  // A repeated delivery id: the hub answers { ok, duplicate, id: delivery_id } and proves no close.
  reply = body => [200, { ok: true, duplicate: true, id: body.delivery_id }];
  assert.deepEqual(await call('c7', 'resolve', plClose('q-3')), { ok: true, status: 'already-recorded', card: 'q-3', delivery_id: sentId() });
  assert.deepEqual(await call('c8', 'question', plQuestion), { ok: true, status: 'already-recorded', card: null, delivery_id: sentId() });

  reply = () => [200, { ok: true }];
  assert.deepEqual(await call('c9', 'resolve', plClose('q-4')), { ok: true, status: 'unconfirmed', card: 'q-4', delivery_id: sentId() });
  assert.deepEqual(await call('c10', 'question', plQuestion), { ok: true, status: 'unconfirmed', card: null, delivery_id: sentId() });
  reply = () => [202, { ok: true, resolved: 'another-card' }];
  assert.deepEqual(await call('c11', 'resolve', plClose('q-5')), { ok: true, status: 'unconfirmed', card: 'q-5', delivery_id: sentId() });
  reply = body => [202, { ok: true, retracted: body.card }];
  assert.deepEqual(await call('c12', 'resolve', plClose('q-6')), { ok: true, status: 'unconfirmed', card: 'q-6', delivery_id: sentId() });

  reply = () => [403, { error: 'project lead cannot post cards during a follow-update turn' }];
  assert.deepEqual(await call('c13', 'needs', { title: 'Need input', body: 'Pick one' }),
    { ok: false, status: 'refused', reason: 'project lead cannot post cards during a follow-update turn' });
  reply = () => [409, { error: 'a follow-update turn may not post cards' }];
  assert.deepEqual(await call('c14', 'retract', plClose('q-1')), { ok: false, status: 'refused', reason: 'a follow-update turn may not post cards' });
  reply = () => [200, { sessions: [], linear: { needs: ['summary'] } }]; assert.deepEqual(JSON.parse(await nativeLead(t, {}, 'lead')('t', 'list', 'wheelchair_session_list', {})).linear, { needs: ['summary'] });
  // An ordinary lead's card answer keeps its existing shape.
  reply = () => [200, { ok: true, linear: 'saved', secret: 'ignored' }]; assert.deepEqual(JSON.parse(await nativeLead(t, {}, 'lead')('t', 'issue', 'wheelchair_card', { kind: 'issue', payload: { summary: 'Work' } })), { ok: true, linear: 'saved' });
  const lead = nativeLead(t, {}, 'lead');
  reply = body => [202, { ok: true, resolved: body.card }];
  assert.deepEqual(JSON.parse(await lead('t', 'l1', 'wheelchair_card', { kind: 'resolve', payload: plClose('q-1') })), { queued: false });
});

test('native project-lead wheelchair_card answers unconfirmed, not a tool failure, when the relay cannot prove delivery', async t => {
  let respond;
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return respond(init);
  });
  const pl = nativeLead(t);
  const call = async (id, kind, payload) => JSON.parse(await pl('t', id, 'wheelchair_card', { kind, payload }));
  const sentId = () => calls.at(-1).body.delivery_id;

  // The machine's synchronous relay answers 503 when the hub is unreachable (machine/service.js /v1/agent/cards).
  respond = () => Response.json({ error: 'the app is unreachable; the resolve card was not recorded; try again in a minute' }, { status: 503 });
  const resolve = await call('u1', 'resolve', plClose('q-1'));
  assert.deepEqual(resolve, { ok: false, status: 'unconfirmed', card: 'q-1', delivery_id: sentId() });
  assert.equal(Object.hasOwn(resolve, 'resolved'), false);
  respond = () => Response.json({ error: 'bad gateway' }, { status: 502 });
  assert.deepEqual(await call('u2', 'retract', plClose('n-1')), { ok: false, status: 'unconfirmed', card: 'n-1', delivery_id: sentId() });
  respond = () => Response.json({ error: 'internal' }, { status: 500 });
  assert.deepEqual(await call('u3', 'question', plQuestion), { ok: false, status: 'unconfirmed', card: null, delivery_id: sentId() });
  respond = () => Response.json({ error: 'timeout' }, { status: 504 });
  assert.deepEqual(await call('u4', 'needs', { title: 'Need a key', body: 'Add the token' }), { ok: false, status: 'unconfirmed', card: null, delivery_id: sentId() });

  // The request deadline fires: AbortSignal.timeout rejects fetch with a TimeoutError.
  respond = () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
  assert.deepEqual(await call('u5', 'resolve', plClose('q-2')), { ok: false, status: 'unconfirmed', card: 'q-2', delivery_id: sentId() });

  // An answer that is not JSON, or larger than the cap, proves nothing either.
  respond = () => new Response('<html>proxy error</html>', { status: 200 });
  assert.deepEqual(await call('u6', 'retract', plClose('q-3')), { ok: false, status: 'unconfirmed', card: 'q-3', delivery_id: sentId() });
  respond = () => new Response(JSON.stringify({ ok: true, resolved: 'q-4', pad: 'x'.repeat(600 * 1024) }), { status: 200 });
  assert.deepEqual(await call('u7', 'resolve', plClose('q-4')), { ok: false, status: 'unconfirmed', card: 'q-4', delivery_id: sentId() });

  // Refusals keep their own shape.
  respond = () => Response.json({ error: 'no such card' }, { status: 404 });
  assert.deepEqual(await call('u8', 'resolve', plClose('q-5')), { ok: false, status: 'refused', reason: 'no such card' });
});

test('native project-lead wheelchair_card reports unknown when the session shuts down mid-request', async t => {
  const stop = new AbortController();
  const journal = new Journal(makeTempSync('native-pl-tools-'), { version: 1, name: 'wc-pl-native-lead', instance: 'one', generation: 1 });
  t.after(() => journal.close());
  const pl = nativeTools.create({ agentTools: 'project-lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } },
    journal, stop.signal);
  let aborted = false;
  t.mock.method(global, 'fetch', async (_url, options) => {
    options.signal.addEventListener('abort', () => { aborted = true; }, { once: true });
    stop.abort();
    throw options.signal.reason;
  });
  assert.deepEqual(JSON.parse(await pl('t', 's1', 'wheelchair_card', { kind: 'resolve', payload: plClose('q-1') })),
    { ok: false, status: 'unknown', reason: 'This may have happened. Check before repeating it.' });
  assert.equal(aborted, true);
  assert.equal(journal.pending.some(event => event.type === 'tool_confirmed'), false);
});

test('an ordinary lead wheelchair_card answered 503 reports unknown', async t => {
  mockFetch(t, () => [503, { error: 'the app is unreachable; the resolve card was not recorded; try again in a minute' }]);
  const lead = nativeLead(t, {}, 'lead');
  assert.deepEqual(JSON.parse(await lead('t', 'l1', 'wheelchair_card', { kind: 'resolve', payload: plClose('q-1') })),
    { ok: false, status: 'unknown', reason: 'This may have happened. Check before repeating it.' });
});

test('native project-lead thread forwards thread-overview; assistant thread still forwards thread', async t => {
  const calls = mockFetch(t, () => [200, { ok: true }]);
  const pl = nativeLead(t);
  const asst = nativeLead(t, {}, 'assistant');
  await pl('t', 'r1', 'wheelchair_project_lead_thread', { thread: 'abc123456789' });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/project-lead');
  assert.deepEqual(calls.at(-1).body, { action: 'thread-overview', thread: 'abc123456789' });
  await asst('t', 'r2', 'wheelchair_assistant_thread', { thread: 'abc123456789' });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/assistant');
  assert.deepEqual(calls.at(-1).body, { action: 'thread', thread: 'abc123456789' });
  const listed = (mode, name) => nativeTools.available(mode).find(s => s.name === name);
  assert.equal(listed('project-lead', 'wheelchair_project_lead_thread').description, 'Read a bounded overview of a thread in this project: status, waiting cards, lead state, and recent messages when already available. Use `wc.js project-lead thread <id>` for full detail; its url opens the thread page, which shows the history available there.');
  assert.equal(listed('assistant', 'wheelchair_assistant_thread').description, 'Read recent messages and cards from a thread.');
  assert.equal(nativeTools.automaticTool('wheelchair_project_lead_thread', 'auto'), true);
});

test('native project-lead lists and forwards save-idea, board-move, board-group, edit-stub, memory-save and memory-correct', async t => {
  const names = new Set(nativeTools.available('project-lead').map(s => s.name));
  const calls = mockFetch(t, () => [200, { ok: true }]);
  const pl = nativeLead(t);
  const cases = [
    ['save_idea', { message: 'Add dark mode', title: 'Dark mode', lane: 'later', group: 'g-1', verification: 'quick' }],
    ['board_move', { moves: [{ thread: 'abc123456789', lane: 'now', group: null }, { thread: 'def123456789', if_auto: true }] }],
    ['board_group', { op: 'rename', group: 'g-1', name: 'Frontend' }],
    ['edit_stub', { thread: 'abc123456789', title: 'New title', context: '', expected_title: 'Old title', expected_text: '' }],
    ['memory_save', { payload: { request_id: 'r1', category: 'fact', text: 'Uses SQLite', source: { type: 'repo', path: 'README.md' } } }],
    ['memory_correct', { payload: { request_id: 'r2', entry: 'm-1', text: 'Uses Postgres', reason: 'The user corrected it' } }],
  ];
  for (const [action, args] of cases) {
    const name = 'wheelchair_project_lead_' + action;
    assert.ok(names.has(name), 'missing ' + name);
    await pl('t', 'six-' + action, name, args);
    assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/project-lead', name);
    assert.deepEqual(calls.at(-1).body, { ...args, action: action.replace(/_/g, '-') }, name);
  }
  assert.equal(calls.length, cases.length);
});

test('native project-lead card posts a question in a delegated follow update with the stamped id, is refused read-only, and resolves in a later ordinary turn', async t => {
  const root = await temp();
  const hub = await hubServer({ answer: (request, body) => (body.kind === 'resolve' ? { ok: true, resolved: body.card } : { id: 'q-del' }) });
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-native-esc', threadId: 'nativeesc', token: 'tok-native-esc', protocol: 2 });
    const pl = nativeLead(t, { WHEELCHAIR_MACHINE_ORIGIN: env.base, WHEELCHAIR_SESSION_TOKEN: s.token });
    s.lead_input.receipts['del-n'] = {
      id: 'del-n', kind: 'follow_update', follow_update_delegated: true,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
    };
    const posted = JSON.parse(await pl('turn-1', 'q', 'wheelchair_card', { kind: 'question', payload: plQuestion }));
    assert.deepEqual(posted, { ok: true, status: 'posted', id: 'q-del' });
    const relayed = hub.calls.at(-1);
    assert.equal(relayed.url, '/api/machine/cards');
    assert.equal(relayed.body.kind, 'question');
    assert.equal(relayed.body.follow_update_submit_id, 'del-n');
    assert.equal(relayed.body.thread_id, 'nativeesc');
    assert.equal(relayed.body.session, 'wc-native-esc');

    s.lead_input.receipts['del-n'].follow_update_delegated = false;
    const before = hub.calls.length;
    const refused = JSON.parse(await pl('turn-1', 'n', 'wheelchair_card', { kind: 'needs', payload: { title: 'Need input', body: 'Pick one' } }));
    assert.deepEqual(refused, { ok: false, status: 'refused', reason: 'project lead cannot post cards during a follow-update turn' });
    assert.equal(hub.calls.length, before);

    s.lead_input.receipts = {};
    const closed = JSON.parse(await pl('turn-2', 'r', 'wheelchair_card', { kind: 'resolve', payload: plClose('q-del') }));
    assert.deepEqual(closed, { ok: true, status: 'resolved', card: 'q-del' });
    const resolve = hub.calls.at(-1);
    assert.equal(resolve.body.kind, 'resolve');
    assert.equal(resolve.body.card, 'q-del');
    assert.equal(resolve.body.thread_id, 'nativeesc');
    assert.equal(resolve.body.follow_update_submit_id, undefined);

    // The hub is unreachable: the machine's synchronous relay answers 503 and the native card says unconfirmed, not a broken tool.
    await hub.close();
    const unproven = JSON.parse(await pl('turn-3', 'r2', 'wheelchair_card', { kind: 'resolve', payload: plClose('q-del') }));
    assert.match(unproven.delivery_id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.deepEqual(unproven, { ok: false, status: 'unconfirmed', card: 'q-del', delivery_id: unproven.delivery_id });
  } finally { await env.close(); await hub.close(); }
});

test('thread-overview passes the project-lead relay in a delegated follow update and is refused for a helper, like thread', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-overview', threadId: 'overview', token: 'tok-overview', protocol: 2 });
    s.lead_input.receipts['del-o'] = {
      id: 'del-o', kind: 'follow_update', follow_update_delegated: true,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
    };
    env.instance.sessions['wc-overview-helper'] = {
      name: 'wc-overview-helper', role: 'researcher', cli: 'claude', account: 'default',
      thread_id: 'overview', token: 'tok-overview-helper', project_lead_helper: true,
      session_instance: 'ovh-inst', pane_generation: 1, status: 'ready', worktree: root,
    };
    for (const action of ['thread', 'thread-overview']) {
      const res = await api(env, 'POST', '/v1/agent/project-lead', { action, thread: 'abc123456789' }, { 'x-wheelchair-session-token': s.token });
      assert.equal(res.status, 200, action);
      assert.equal(hub.calls.at(-1).url, '/api/machine/project-lead');
      assert.equal(hub.calls.at(-1).body.action, action);
      assert.equal(hub.calls.at(-1).body.follow_update_submit_id, 'del-o');
      const before = hub.calls.length;
      const helper = await api(env, 'POST', '/v1/agent/project-lead', { action, thread: 'abc123456789' }, { 'x-wheelchair-session-token': 'tok-overview-helper' });
      assert.equal(helper.status, 403, action);
      assert.equal(hub.calls.length, before);
    }
  } finally { await env.close(); await hub.close(); }
});

// The read-only follow-update allow-list in machine/service.js (/v1/agent/project-lead) must admit
// thread-overview wherever it admits thread. The build lead owns that one-line change; remove
// `todo` when it lands.
test('thread-overview passes the project-lead relay in a read-only follow update, like thread', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyClaude, config: { hub_url: hub.url } });
  try {
    const s = seedEnrolledLead(env, { name: 'wc-overview-ro', threadId: 'overviewro', token: 'tok-overview-ro', protocol: 2 });
    s.lead_input.receipts['ro-o'] = {
      id: 'ro-o', kind: 'follow_update', follow_update_delegated: false,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 },
    };
    for (const action of ['thread', 'thread-overview']) {
      const res = await api(env, 'POST', '/v1/agent/project-lead', { action, thread: 'abc123456789', follow_update_submit_id: 'spoofed' }, { 'x-wheelchair-session-token': s.token });
      assert.equal(res.status, 200, action);
      assert.equal(hub.calls.at(-1).body.action, action);
      assert.equal(hub.calls.at(-1).body.follow_update_submit_id, undefined);
    }
    const refused = await api(env, 'POST', '/v1/agent/project-lead', { action: 'message', thread: 'abc123456789', text: 'hi' }, { 'x-wheelchair-session-token': s.token });
    assert.equal(refused.status, 403);
  } finally { await env.close(); await hub.close(); }
});

test('agent authorization refusals preserve their reasons before reaching the hub', async t => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url } });
  const journal = new Journal(makeTempSync('agent-refusal-'), { version: 1, name: 'wc-pl-native-lead', instance: 'one', generation: 1 });
  t.after(() => journal.close());
  try {
    const lead = seedEnrolledLead(env);
    const helper = { ...lead, name: 'wc-helper', token: 'helper', project_lead: false, project_lead_helper: true };
    const drafter = { ...lead, name: 'wc-drafter', token: 'drafter', project_lead: false, purpose: 'planning' };
    env.instance.sessions[helper.name] = helper;
    env.instance.sessions[drafter.name] = drafter;
    const check = async (agent, route, body, reason) => {
      const before = hub.calls.length;
      const result = await api(env, 'POST', route, body, { 'x-wheelchair-session-token': agent.token });
      assert.equal(result.status, 403);
      assert.equal(result.body.error, reason);
      assert.equal(result.body.agent_reason, true);
      assert.equal(hub.calls.length, before);
    };
    await check(helper, '/v1/agent/project-lead', {}, "a project-lead helper can't do that");
    await check(lead, '/v1/agent/git', {}, "a project lead can't do that");
    await check(drafter, '/v1/agent/git', {}, "a planning drafter can't do that");
    await check(drafter, '/v1/agent/session', { action: 'start' }, "a planning drafter can't start or stop sessions");
    lead.lead_input.receipts.ro = { id: 'ro', kind: 'follow_update', follow_update_delegated: false,
      disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 } };
    const readOnly = 'project lead cannot perform state-changing actions during a follow-update turn';
    const consult = 'project lead cannot settle consultations during a follow-update turn';
    const start = 'cannot start or stop helpers during a follow-update turn';
    await check(lead, '/v1/agent/project-lead', { action: 'message' }, readOnly);
    await check(lead, '/v1/agent/session', { action: 'start' }, start);
    const tool = nativeTools.create({ agentTools: 'project-lead', env: {
      WHEELCHAIR_MACHINE_ORIGIN: env.base, WHEELCHAIR_SESSION_TOKEN: lead.token,
    } }, journal, new AbortController().signal);
    const call = async (id, name, args, reason) => {
      const before = hub.calls.length;
      assert.deepEqual(JSON.parse(await tool('turn', id, name, args)), { ok: false, status: 'refused', reason });
      assert.equal(hub.calls.length, before);
    };
    await call('message', 'wheelchair_project_lead_message', { thread: 'target', text: 'hello' }, readOnly);
    await call('start', 'wheelchair_session_start', { role: 'researcher', attempt: 'one', title: 'Read', brief: 'Read' }, start);
    lead.lead_input.receipts.ro.follow_update_delegated = true;
    await check(lead, '/v1/agent/project-lead', { action: 'consult-reply' }, consult);
    await call('consult', 'wheelchair_project_lead_consult_reply', { request_id: 'request', text: 'hello' }, consult);
  } finally { await env.close(); await hub.close(); }
});
