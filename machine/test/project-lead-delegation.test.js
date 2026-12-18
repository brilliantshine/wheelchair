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
const { makeTemp } = require('../../test-support/run-dir');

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
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: listen, ...(options.config || {}) }));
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
