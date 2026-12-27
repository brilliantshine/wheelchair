'use strict';
// The hub must not tell a starter "your session ended" while that session still runs, and must not
// let a replacement worker share a worktree with a worker whose tmux session still exists.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, sharedSetup, close, api, machinePost, event } = require('./helpers/app.js');
const { Hub } = require('../app/hub.js');

async function threadWithWorker(c, project, attempt) {
  const made = (await api(c, '/threads', { method: 'POST', body: { project } })).body;
  const lead = made.sessions[0];
  const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: `${attempt}-sub` })).body.session;
  const worker = (await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: attempt, brief: 'work' })).body.session;
  return { made, lead, sub, worker };
}

async function until(check) {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(check());
}

test('a session started after the initial roster read is not reported ended', async (t) => {
  const c = await setup();
  let releaseListing;
  try {
    const { made, sub } = await threadWithWorker(c, '/tmp/ended-race', 'race');
    const hub = new Hub({ stateDir: c.state });
    const late = 'wc-late-worker';
    const listing = new Promise(resolve => { releaseListing = resolve; });
    let rosterReads = 0;
    const call = hub.call.bind(hub);
    t.mock.method(hub, 'call', async (...args) => {
      const response = await call(...args);
      if (args[1] === '/v1/sessions' && args[2] === 'GET' && ++rosterReads === 1) await listing;
      return response;
    });
    const poll = hub.pollDead();
    await until(() => rosterReads >= 1);
    await hub.withThread(made.id, async () => {
      // The first roster snapshot predates the persisted start.
      c.machine.sessions.set(late, { name: late, thread_id: made.id, role: 'worker', status: 'ready', running: true });
      const thread = await hub.thread(made.id);
      thread.sessions.push({ name: late, role: 'worker', started_by: sub.name, token: 'x', status: 'ready', live: true, queue: [], created_at: new Date().toISOString() });
      await hub.save(thread);
    });
    releaseListing();
    await poll;
    assert.equal(rosterReads, 2);
    const thread = await hub.thread(made.id);
    assert.equal(thread.sessions.find((s) => s.name === late).live, true);
    assert.equal((thread.sent || []).some((entry) => entry.text.includes(`${late} ended`)), false);
  } finally {
    releaseListing?.();
    await close(c);
  }
});

const busy = sharedSetup({ machine: { identityRoles: ['worker'] } });

// Runs one poll of a new hub while the thread's lock is held from the given moment until the poll has
// either read the roster or given up.
async function pollWhileBusy(t, c, id, moment) {
  const hub = new Hub({ stateDir: c.state });
  let release, rosterRead;
  const hold = new Promise((resolve) => { release = resolve; });
  const answered = new Promise((resolve) => { rosterRead = resolve; });
  let held = false;
  const takeLock = () => { if (!held) { held = true; hub.withThread(id, () => hold); } };
  const snapshot = hub.threadSnapshot.bind(hub);
  t.mock.method(hub, 'threadSnapshot', async (wanted) => {
    const saved = await snapshot(wanted);
    if (moment === 'during the saved read' && wanted === id) takeLock();
    return saved;
  });
  const call = hub.call.bind(hub);
  t.mock.method(hub, 'call', async (...args) => {
    const response = await call(...args);
    if (args[1] === '/v1/sessions' && args[2] === 'GET') {
      if (moment === 'during the roster read') takeLock();
      rosterRead();
    }
    return response;
  });
  if (moment === 'before the poll') takeLock();
  const poll = hub.pollDead();
  try {
    await Promise.race([poll, answered]);
    // Let the poll act on the answer while the lock is still held.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(held, true);
  } finally {
    release();
    await poll;
  }
  return hub.thread(id);
}

function die(c, target) {
  Object.assign(c.machine.sessions.get(target.name), { status: 'stopped', running: false });
}

// Other timers take a thread's lock at the same moments as the roster poll.
for (const role of ['lead', 'worker']) for (const moment of ['before the poll', 'during the saved read', 'during the roster read']) {
  test(`a ${role} that died is recorded when the thread becomes busy ${moment}`, async (t) => {
    const c = await busy.setup();
    const { made, lead, worker } = await threadWithWorker(c, '/tmp/ended-busy', 'busy');
    const target = role === 'lead' ? lead : worker;
    die(c, target);
    const thread = await pollWhileBusy(t, c, made.id, moment);
    const ended = thread.sessions.find((s) => s.name === target.name);
    assert.equal(ended.live, false);
    assert.equal(ended.status, 'ended');
    if (role === 'lead') assert.equal(ended._stall.reason, 'ended');
  });
}

test('a pending post-verification cancellation does not take a busy thread\'s roster check', async (t) => {
  const c = await busy.setup();
  const { made, lead, worker } = await threadWithWorker(c, '/tmp/ended-cancel', 'cancel');
  const hub = new Hub({ stateDir: c.state });
  await hub.withThread(made.id, async () => {
    const thread = await hub.thread(made.id);
    Object.assign(thread.sessions.find((s) => s.name === worker.name), { post_verify_card: 'card', post_verify_cancel_pending: true });
    await hub.save(thread);
  });
  die(c, lead);
  const thread = await pollWhileBusy(t, c, made.id, 'before the poll');
  assert.equal(thread.sessions.find((s) => s.name === lead.name).live, false);
});

test('a busy thread whose agents all run does not hold up the roster poll', async () => {
  const c = await busy.setup();
  const { made } = await threadWithWorker(c, '/tmp/ended-calm', 'calm');
  const hub = new Hub({ stateDir: c.state });
  let release;
  const held = hub.withThread(made.id, () => new Promise((resolve) => { release = resolve; }));
  try {
    await hub.pollDead();
    assert.equal(hub.isThreadLocked(made.id), true);
  } finally {
    release();
    await held;
  }
});

test('a session the machine could not check stays live; one gone from tmux ends', async () => {
  const c = await setup({ machine: { identityRoles: ['worker'] } });
  try {
    const { made, worker } = await threadWithWorker(c, '/tmp/ended-unknown', 'unknown');
    const hub = new Hub({ stateDir: c.state });
    delete c.machine.sessions.get(worker.name).running;
    await hub.pollDead();
    assert.equal((await hub.thread(made.id)).sessions.find((s) => s.name === worker.name).live, true);
    // Recorded stopped while tmux still has it (a failed kill): still live.
    Object.assign(c.machine.sessions.get(worker.name), { status: 'stopped', running: true });
    await hub.pollDead();
    assert.equal((await hub.thread(made.id)).sessions.find((s) => s.name === worker.name).live, true);
    c.machine.sessions.get(worker.name).running = false;
    await hub.pollDead();
    const target = (await hub.thread(made.id)).sessions.find((s) => s.name === worker.name);
    assert.equal(target.live, false);
    assert.equal(target.status, 'ended');
  } finally { await close(c); }
});

test('--replaces is refused while the old worker still runs in tmux', async () => {
  const c = await setup();
  try {
    const { made, sub, worker } = await threadWithWorker(c, '/tmp/ended-replace', 'replace');
    const hub = new Hub({ stateDir: c.state });
    // The hub's record says ended (the false notice), but tmux still has the session.
    await hub.withThread(made.id, async () => {
      const thread = await hub.thread(made.id);
      Object.assign(thread.sessions.find((s) => s.name === worker.name), { live: false, status: 'ended' });
      await hub.save(thread);
    });
    const start = (attempt) => machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: attempt, brief: 'again', replaces: worker.name });
    const refused = await start('replace-2');
    assert.equal(refused.status, 409);
    assert.match(JSON.stringify(refused.body), /still running in tmux/);
    c.machine.sessions.get(worker.name).running = false;
    const accepted = await start('replace-3');
    assert.equal(accepted.status, 200);
    const call = c.machine.calls.filter((x) => x.method === 'POST' && x.path === '/v1/sessions').at(-1);
    assert.equal(call.body.worktree, `/tmp/${worker.name}`);
    // A second replacement of the same worker would share the first replacement's worktree.
    const second = await start('replace-4');
    assert.equal(second.status, 409);
    assert.match(JSON.stringify(second.body), /already working in that worktree/);
  } finally { await close(c); }
});

test('session lifecycle scrubs pending_initial, keeps live/waiting/unanswered payloads, compacts terminal/archived, and cleans up on delete', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const c = await setup({ machine: { identityRoles: ['worker'] } });
  try {
    const made = (await api(c, '/threads', { method: 'POST', body: { project: '/tmp/ended-compact' } })).body;
    const lead = made.sessions[0];
    const sub = (await machinePost(c, '/machine/session', { calling_session: lead.name, action: 'start', role: 'sub-lead', attempt_id: 'sub-1' })).body.session;
    const hub = new Hub({ stateDir: c.state });

    // Machine returns pending_initial on start; hub must scrub it immediately without mutating machine's copy, while keeping live brief.
    const liveBrief = 'Live worker brief\nMore detail';
    const liveRes = await machinePost(c, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: 'live-1', brief: liveBrief });
    assert.equal(liveRes.status, 200);
    const liveName = liveRes.body.session.name;
    let stored = await hub.thread(made.id);
    let liveSess = stored.sessions.find((s) => s.name === liveName);
    assert.equal(Object.hasOwn(liveSess, 'pending_initial'), false);
    assert.equal(liveSess.brief, liveBrief);

    // Live starting session preserves pending_start and brief across save and sweep.
    await hub.withThread(made.id, async () => {
      const t = await hub.thread(made.id);
      t.sessions.push({
        name: 'wc-starting-live',
        role: 'worker',
        started_by: lead.name,
        live: true,
        status: 'starting',
        brief: 'Starting brief',
        pending_start: { role: 'worker', brief: 'Starting brief' },
        created_at: new Date().toISOString(),
      });
      await hub.save(t);
    });
    await hub.state.sweepSessionBriefs();
    stored = await hub.thread(made.id);
    const startingLive = stored.sessions.find((s) => s.name === 'wc-starting-live');
    assert.equal(startingLive.live, true);
    assert.equal(startingLive.status, 'starting');
    assert.equal(startingLive.brief, 'Starting brief');
    assert.deepEqual(startingLive.pending_start, { role: 'worker', brief: 'Starting brief' });

    // Retryable waiting session (live: true, status: 'waiting') keeps pending_start and brief across save.
    await hub.withThread(made.id, async () => {
      const t = await hub.thread(made.id);
      t.sessions.push({
        name: 'wc-wait-live',
        role: 'worker',
        started_by: lead.name,
        live: true,
        status: 'waiting',
        brief: 'Waiting brief',
        pending_start: { role: 'worker', brief: 'Waiting brief' },
        created_at: new Date().toISOString(),
      });
      await hub.save(t);
    });
    stored = await hub.thread(made.id);
    const waitingLive = stored.sessions.find((s) => s.name === 'wc-wait-live');
    assert.equal(waitingLive.brief, 'Waiting brief');
    assert.ok(waitingLive.pending_start);

    // Unanswered start keeps unanswered_start and brief until resolved.
    await hub.withThread(made.id, async () => {
      const t = await hub.thread(made.id);
      t.sessions.push({
        name: 'wc-unanswered',
        role: 'worker',
        started_by: lead.name,
        attempt_id: 'unans-1',
        live: false,
        status: 'failed',
        ended_at: new Date().toISOString(),
        brief: 'Unanswered brief',
        unanswered_start: { body: { brief: 'Unanswered brief' }, first_message: true },
        created_at: new Date().toISOString(),
      });
      await hub.save(t);
    });
    stored = await hub.thread(made.id);
    const unans = stored.sessions.find((s) => s.name === 'wc-unanswered');
    assert.equal(unans.brief, 'Unanswered brief');
    assert.ok(unans.unanswered_start);

    // Terminal pollDead compacts ended session, relocates brief, and keeps exact API brief.
    c.machine.sessions.get(liveName).running = false;
    await hub.pollDead();
    stored = await hub.thread(made.id);
    liveSess = stored.sessions.find((s) => s.name === liveName);
    assert.equal(liveSess.live, false);
    assert.equal(Object.hasOwn(liveSess, 'brief'), false);
    assert.ok(liveSess.brief_ref);
    assert.deepEqual((await api(c, `/sessions/${liveName}/brief`)).body, { brief: liveBrief });

    // Clearing unanswered_start compacts that session on save.
    await hub.withThread(made.id, async () => {
      const t = await hub.thread(made.id);
      delete t.sessions.find((s) => s.name === 'wc-unanswered').unanswered_start;
      await hub.save(t);
    });
    stored = await hub.thread(made.id);
    const unansAfter = stored.sessions.find((s) => s.name === 'wc-unanswered');
    assert.equal(Object.hasOwn(unansAfter, 'brief'), false);
    assert.ok(unansAfter.brief_ref);
    assert.deepEqual((await api(c, '/sessions/wc-unanswered/brief')).body, { brief: 'Unanswered brief' });

    // Finish any accepted lead input before exercising archive compaction.
    const leadBeforeArchive = stored.sessions.find(s => s.name === lead.name);
    if (leadBeforeArchive.legacy_completion_hold) {
      const ended = await event(c, made.id, lead.name, 'turn-ended', {
        submit_id: leadBeforeArchive.legacy_completion_hold.submit_id,
      });
      assert.equal(ended.status, 202);
    }
    // Archiving drops stale pending_start on non-live waiting sessions and retains relocated briefs.
    const archivedRes = await api(c, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal(archivedRes.status, 200);
    stored = await hub.thread(made.id);
    const waitAfterArchive = stored.sessions.find((s) => s.name === 'wc-wait-live');
    assert.equal(waitAfterArchive.live, false);
    assert.equal(waitAfterArchive.status, 'waiting');
    assert.equal(Object.hasOwn(waitAfterArchive, 'pending_start'), false);
    assert.equal(Object.hasOwn(waitAfterArchive, 'brief'), false);
    assert.ok(waitAfterArchive.brief_ref);
    assert.deepEqual((await api(c, '/sessions/wc-wait-live/brief')).body, { brief: 'Waiting brief' });

    // Permanent deletion removes relocated briefs from disk.
    const briefsFolder = path.join(c.state, 'session-briefs', made.id);
    assert.ok((await fs.readdir(briefsFolder)).length >= 3);
    await hub.state.deleteThread(made.id);
    await assert.rejects(fs.stat(briefsFolder), { code: 'ENOENT' });
  } finally { await close(c); }
});

test('live restart omits machine pending_initial on replacement adoption and retains recovery_start inputs', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const liveRestart = require('../app/live-restart.js');
  const dir = await makeTemp('ended-live-restart-');
  const hub = new Hub({ stateDir: dir, codeVersion: 'v1' });
  await hub.state.init();
  await fs.writeFile(path.join(dir, 'settings.json'), JSON.stringify({
    permission_mode: 'auto',
    codex_mode: 'sandboxed',
    accounts: [{ id: 'default-claude', provider: 'claude', name: 'Claude' }],
    disconnected_projects: [],
  }));
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: 7374, secret: 's' },
  }));

  const now = new Date().toISOString();
  await hub.save({
    id: 'lr-thread',
    title: 'Live Restart Thread',
    machine: 'hub',
    project: '/tmp/lr-proj',
    worktree: '/tmp/wt/lr',
    branch: 'wc/lr-thread',
    default_branch: 'main',
    cli: 'claude',
    provider: 'claude',
    created_at: now,
    user_at: now,
    cards: [],
    pinned: {},
    sent: [],
    queues: {},
    sessions: [
      {
        name: 'wc-lr-thread-lead',
        role: 'lead',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        live: true,
        ready: true,
        status: 'ready',
        launch_confirmed: true,
        turn_ended: true,
        created_at: now,
        brief: 'Original lead prompt',
        pending_initial: 'Duplicate lead prompt',
        queue: [],
      },
    ],
  });
  await hub.save({
    id: 'lr-recovery-thread',
    title: 'Recovery Wait Thread',
    machine: 'hub',
    project: '/tmp/lr-proj',
    project_lead: true,
    created_at: now,
    cards: [],
    pinned: {},
    sent: [],
    queues: {},
    sessions: [
      {
        name: 'wc-lr-recovery-wait',
        role: 'lead',
        live: true,
        status: 'waiting',
        recovery_start: true,
        brief: 'Recovery wait brief',
        pending_start: { role: 'lead', brief: 'Recovery wait brief' },
        created_at: now,
        queue: [],
      },
    ],
  });

  const machineSessions = new Map();
  hub.prepareCall = async (machine, route, method, body) => async () => hub.call(machine, route, method, body);
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status' && method === 'GET') {
      return {
        live_restart: 1,
        version: 'v1',
        claude: { installed: true, logged_in: true },
        accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }],
        sessions: [...machineSessions.values()],
      };
    }
    if (route === '/v1/sessions' && method === 'GET') {
      return [...machineSessions.values()];
    }
    if (route.endsWith('/restart') && body?.action === 'stop') {
      return { state: 'stopped' };
    }
    if (route === '/v1/sessions' && method === 'POST') {
      const created = {
        name: body.name,
        thread_id: body.thread_id,
        role: body.role,
        restart_attempt: body.restart_attempt,
        cli: body.cli,
        account: body.account.id,
        model: body.model,
        status: 'ready',
        worktree: '/tmp/wt/lr',
        pending_initial: 'Machine-generated launch prompt that must not be saved on hub',
      };
      machineSessions.set(body.name, created);
      return structuredClone(created);
    }
    if (route.endsWith('/restart') && body?.action === 'inspect') {
      const name = decodeURIComponent(route.split('/')[3]);
      const entry = machineSessions.get(name);
      return { state: 'running', session: structuredClone(entry) };
    }
    if (route.includes('/submit') && method === 'POST') {
      return { ok: true };
    }
    return {};
  };

  const outcome = await liveRestart.startOrReplay(hub, 'lr-thread', {
    expected_lead: 'wc-lr-thread-lead',
    attempt_id: 'att-lr-1',
  });
  assert.equal(outcome.state, 'succeeded');

  const after = await hub.thread('lr-thread');
  const rep = after.sessions.find((s) => s.name === outcome.replacement);
  assert.ok(rep);
  assert.equal(Object.hasOwn(rep, 'pending_initial'), false);

  const oldLead = after.sessions.find((s) => s.name === 'wc-lr-thread-lead');
  assert.equal(oldLead.live, false);
  assert.equal(Object.hasOwn(oldLead, 'pending_initial'), false);
  assert.equal(Object.hasOwn(oldLead, 'brief'), false);
  assert.ok(oldLead.brief_ref);
  assert.equal(await hub.state.readSessionBrief('lr-thread', oldLead.brief_ref), 'Original lead prompt');

  const recThread = await hub.thread('lr-recovery-thread');
  const rec = recThread.sessions.find((s) => s.name === 'wc-lr-recovery-wait');
  assert.equal(rec.recovery_start, true);
  assert.equal(rec.brief, 'Recovery wait brief');
  assert.ok(rec.pending_start);
});

test('startOnMachine sanitizes pending_initial across startSession and resumeUnanswered without mutating machine session object', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const sessions = require('../app/sessions.js');
  const dir = await makeTemp('ended-sanitize-');
  const hub = new Hub({ stateDir: dir, codeVersion: 'v1' });
  await hub.state.init();
  await fs.writeFile(path.join(dir, 'settings.json'), JSON.stringify({
    permission_mode: 'auto',
    codex_mode: 'sandboxed',
    accounts: [{ id: 'default-claude', provider: 'claude', name: 'Claude' }],
    disconnected_projects: [],
  }));
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: 7374, secret: 's' },
  }));

  const now = new Date().toISOString();
  await hub.save({
    id: 'san-thread',
    title: 'Sanitize Thread',
    machine: 'hub',
    project: '/tmp/san-proj',
    worktree: '/tmp/wt/san',
    branch: 'wc/san-thread',
    default_branch: 'main',
    created_at: now,
    cards: [],
    pinned: {},
    queues: {},
    sessions: [
      {
        name: 'wc-san-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        created_at: now,
        queue: [],
      },
      {
        name: 'wc-san-unans',
        role: 'reviewer',
        started_by: 'wc-san-lead',
        attempt_id: 'u-1',
        live: false,
        status: 'failed',
        ended_at: now,
        brief: 'Resume brief',
        unanswered_start: {
          body: { name: 'wc-san-unans', token: 'tok-u', role: 'reviewer', brief: 'Resume brief' },
          first_message: true,
        },
        queue: [],
      },
    ],
  });

  const machineRecords = new Map();
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status' && method === 'GET') {
      return {
        version: 'v1',
        claude: { installed: true, logged_in: true },
        accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }],
      };
    }
    if (route === '/v1/sessions' && method === 'POST') {
      const record = {
        name: body.name,
        role: body.role,
        cli: body.cli || 'claude',
        status: 'ready',
        pending_initial: `machine-owned-${body.name}`,
      };
      machineRecords.set(body.name, record);
      // Return the direct machine record reference to ensure hub sanitization does not mutate it.
      return record;
    }
    return {};
  };

  const started = await sessions.startSession(hub, await hub.thread('san-thread'), {
    role: 'worker',
    started_by: 'wc-san-lead',
    attempt_id: 's-1',
    brief: 'Start brief',
    worktree: '/tmp/wt/s1',
    branch: 'wc/s1',
  });
  assert.equal(Object.hasOwn(started, 'pending_initial'), false);
  assert.equal(machineRecords.get(started.name).pending_initial, `machine-owned-${started.name}`);

  const threadForResume = await hub.thread('san-thread');
  const resumed = await sessions.sessionRequest(hub, {
    calling_session: 'wc-san-lead',
    action: 'start',
    role: 'reviewer',
    attempt_id: 'u-1',
    brief: 'Resume brief',
  });
  assert.equal(Object.hasOwn(resumed.session, 'pending_initial'), false);
  assert.equal(machineRecords.get('wc-san-unans').pending_initial, 'machine-owned-wc-san-unans');

  const stored = await hub.thread('san-thread');
  for (const s of stored.sessions) {
    assert.equal(Object.hasOwn(s, 'pending_initial'), false);
  }
  assert.ok(threadForResume);
});

test('definite refusal while replaying an unanswered lead clears its uncertainty', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const sessions = require('../app/sessions.js');
  const { refusal } = require('../app/state.js');
  const hub = new Hub({ stateDir: await makeTemp('lead-resume-refusal-'), codeVersion: 'v1' });
  await hub.state.init();
  const lead = { name: 'lead-resume', role: 'lead', live: false, status: 'failed', start_unconfirmed: true, queue: [], unanswered_start: { body: { name: 'lead-resume', role: 'lead', cli: 'claude' } } };
  const thread = { id: 'resume-refusal', machine: 'hub', project: '/tmp/project', sessions: [lead], cards: [], queues: {}, sent: [] };
  await hub.save(thread);
  hub.call = async () => { throw Object.assign(refusal(422, 'start refused'), { machine_response: true }); };
  try {
    await assert.rejects(sessions.resumeUnanswered(hub, thread, lead), error => error.status === 422 && error.agent_reason === true);
    const saved = await hub.state.thread(thread.id);
    assert.equal(saved.sessions[0].start_unconfirmed, undefined);
    lead.start_unconfirmed = true;
    lead.unanswered_start = { body: { name: 'lead-resume', role: 'lead', cli: 'claude' } };
    await hub.save(thread);
    hub.call = async () => { throw require('../app/state.js').appError(409, 'local check could not replay'); };
    await assert.rejects(sessions.resumeUnanswered(hub, thread, lead), error => error.status === 409);
    assert.equal((await hub.state.thread(thread.id)).sessions[0].start_unconfirmed, true);
  } finally { await hub.close(); }
});

async function splitLeadResume(t, retire) {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const sessions = require('../app/sessions.js');
  const { refusal } = require('../app/state.js');
  const balancer = require('../app/balancer.js');
  const admission = require('../app/agy-admission.js');
  let choices = 0;
  t.mock.method(balancer, 'choose', async () => {
    choices++;
    if (retire && choices > 1) return { wait: { reason: 'no room', until: '2099-01-01T00:00:00Z' } };
    return { provider: 'gemini', account: { id: 'default-gemini' }, slot: 'heavy', quota_pool: 'third-party', model: 'claude-test', effort: 'high', sign_in_generation: 'gen-1' };
  });
  t.mock.method(admission, 'resolveAntigravityAdmission', async () => ({ ok: true, model: 'claude-test', effort: 'high', sign_in_generation: 'gen-1' }));
  {
    choices = 0;
    const hub = new Hub({ stateDir: await makeTemp('split-lead-resume-'), codeVersion: 'v1' });
    await hub.state.init();
    hub.machines = async () => ({ hub: { name: 'hub', address: 'local' } });
    hub.allThreads = async () => [];
    const body = { name: 'lead-split', thread_id: 'split-resume', role: 'lead', cli: 'agy', account: { id: 'default-gemini' }, quota_pool: 'third-party', model: 'claude-test', effort: 'high', sign_in_generation: 'gen-1', attempt_id: 'attempt' };
    const lead = { name: body.name, role: 'lead', live: false, status: 'failed', start_unconfirmed: true, queue: [], unanswered_start: { body, machine: 'hub', input: { role: 'lead' }, ...(retire ? { refused: 'old refusal' } : {}) } };
    const thread = { id: body.thread_id, machine: 'hub', project: '/tmp/project', sessions: [lead], cards: [], queues: {}, sent: [] };
    await hub.save(thread);
    let retiredSave;
    const save = hub.save.bind(hub);
    hub.save = async record => {
      if (record.sessions[0].retired_dispatches?.length && retiredSave === undefined) retiredSave = Object.hasOwn(record.sessions[0], 'start_unconfirmed');
      return save(record);
    };
    hub.call = async (_machine, route) => {
      if (route === '/v1/status') return { version: 'v1' };
      if (route === '/v1/sessions/retire-if-unadmitted') return { state: 'retired' };
      if (route === '/v1/sessions') throw Object.assign(refusal(422, 'start refused'), { machine_response: true });
      return {};
    };
    try {
      if (retire) {
        const waiting = await sessions.resumeUnanswered(hub, thread, lead);
        assert.equal(waiting.status, 'waiting');
        assert.equal(retiredSave, false);
      } else {
        await assert.rejects(sessions.resumeUnanswered(hub, thread, lead), error => error.status === 422 && error.agent_reason === true);
      }
      const saved = await hub.state.thread(thread.id);
      assert.equal(saved.sessions[0].start_unconfirmed, undefined);
    } finally { await hub.close(); }
  }
}

test('a split lead clears uncertainty on a definite refusal', t => splitLeadResume(t, false));

test('a split lead clears uncertainty when retirement is confirmed', t => splitLeadResume(t, true));

test('an ambiguous historical attempt is not a definite refusal', async () => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const sessions = require('../app/sessions.js');
  const hub = new Hub({ stateDir: await makeTemp('ambiguous-attempt-') });
  await hub.state.init();
  const thread = { id: 'ambiguous', machine: 'hub', project: '/tmp/project', cards: [], queues: {}, sent: [], sessions: [
    { name: 'lead', role: 'lead', live: true, status: 'ready', queue: [] },
    { name: 'past-mapper', role: 'mapper', started_by: 'lead', attempt_id: 'attempt', live: false, status: 'ended', queue: [] },
  ] };
  await hub.save(thread);
  try {
    const before = structuredClone(await hub.state.thread(thread.id));
    await assert.rejects(sessions.sessionRequest(hub, { action: 'start', calling_session: 'lead', role: 'mapper', attempt_id: 'attempt' }), error => error.status === 409 && error.agent_reason === undefined);
    assert.deepEqual(await hub.state.thread(thread.id), before);
  } finally { await hub.close(); }
});
