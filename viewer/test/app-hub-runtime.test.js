'use strict';

const { makeTemp } = require('../../test-support/run-dir');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { Hub } = require('../app/hub.js');
const { api, card, close, thread, waitForHubEffect } = require('./helpers/app.js');
const { withoutAppTrailer } = require('./helpers/app-machine.js');
const { startServer } = require('./helpers/server.js');
const { withContext } = require('./helpers/app-hub.js');

test('sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const settings = require('../app/settings.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => {
      s.assistant = 'on';
      s.accounts.push({ id: 'gpt-two', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false });
    });
    const machines = await hub.machines();
    const machineKey = Object.keys(machines)[0];
    let mode = 'target-claude';
    t.mock.method(balancer, 'choose', async (_hub, _thread, role) => {
      if (role !== 'lead') return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
      if (mode === 'target-claude') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: { provider: 'claude', account: 'default-claude', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'unknown') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: null, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'supersede-gpt') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'gpt-two', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'capacity-disproved') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: null, disproved: true, signedIn: ['default-gpt'] },
        };
      }
      return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-lifecycle', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      await sessions.startSession(hub, current, { role: 'lead', brief: '', tier: 'top' });
    });

    // (1) Concurrent/overlapping retries keep one request card ID and one notice.
    await Promise.all([sessions.retryWaiting(hub), sessions.retryWaiting(hub)]);
    let stored = await hub.thread(record.id);
    const firstCardId = stored.sessions[0].sign_in_request.card_id;
    assert.ok(firstCardId);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'sign_in').length, 1);
    assert.equal(stored._assistant_notices.length, 1);

    // (2) Dismiss closes card, keeps request active across retry and hub restart.
    await hub.dismiss(record.id, firstCardId);
    const restartedHub = new Hub({ stateDir: context.state });
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    const dismissedCard = stored.cards.find(c => c.id === firstCardId);
    assert.equal(dismissedCard.answered, true);
    assert.equal(dismissedCard.resolved_by, 'user');
    assert.equal(stored.sessions[0].sign_in_request.card_id, firstCardId);
    assert.equal(stored.sessions[0].sign_in_request.active, true);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
    assert.equal(stored._assistant_notices.length, 1);

    // (5) Temporary unknown evidence preserves the active occurrence.
    mode = 'unknown';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, firstCardId);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);

    // (6) Superseding a target closes the old card (if open) and creates a new request & notice.
    mode = 'supersede-gpt';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    const secondCardId = stored.sessions[0].sign_in_request.card_id;
    assert.notEqual(secondCardId, firstCardId);
    const secondCard = stored.cards.find(c => c.id === secondCardId);
    assert.equal(secondCard.answered, false);
    assert.match(secondCard.body, /GPT/);
    assert.match(secondCard.body, /work/);
    assert.match(secondCard.body, /Settings → AI providers → Accounts → Sign in/);
    assert.equal(stored._assistant_notices.length, 2);

    // (7) Another ready account signs in at capacity -> disproved closes the open request.
    mode = 'capacity-disproved';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);
    assert.equal(stored.cards.find(c => c.id === secondCardId).answered, true);
    assert.equal(stored.cards.find(c => c.id === secondCardId).resolved_by, 'app');
  });
});

test('sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    const machines = await hub.machines();
    const machineKey = Object.keys(machines)[0];
    let phase = 'wait';
    t.mock.method(balancer, 'choose', async () => {
      if (phase === 'wait') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'default-gpt', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      return {
        provider: 'gpt',
        account: { id: 'default-gpt', provider: 'gpt', name: 'default' },
        slot: 'heavy',
        signIn: { target: null, disproved: true, signedIn: ['default-gpt'] },
      };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-preflight', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });

    // Preflight refusal after confirmed sign-in: request must already be closed.
    phase = 'select';
    const origCall = hub.call.bind(hub);
    let failMode = 'preflight';
    hub.call = async (machine, route, method, body, ...rest) => {
      if (route === '/v1/preflight' && failMode === 'preflight') {
        const err = new Error('preflight failed');
        err.status = 409;
        err.body = { output: 'refresh failed' };
        throw err;
      }
      if (route === '/v1/status' && failMode === 'version') {
        return { version: '0.0.0-old', commit: '0000000' };
      }
      return origCall(machine, route, method, body, ...rest);
    };

    await assert.rejects(
      hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      }),
      /Codex preflight failed/,
    );
    let stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.blocker_type === 'sign_in').answered, true);

    // Re-create request, then fail on version mismatch (/v1/status outOfDate).
    phase = 'wait';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card2 = stored.sessions[0].sign_in_request.card_id;
    assert.ok(card2);

    phase = 'select';
    failMode = 'version';
    await assert.rejects(
      hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      }),
      /machine service out of date/,
    );
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card2).answered, true);
  });
});

test('sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const settings = require('../app/settings.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    // Register local machine as 'hearth' in machines.json while thread.machine is 'hub'.
    const machines = await hub.machines();
    const firstKey = Object.keys(machines)[0];
    const entry = machines[firstKey];
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hearth: { ...entry, name: 'hearth' } }));
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port, secret_file: entry.secret_file }));
    await settings.update(hub, s => {
      s.assistant = 'on';
      s.accounts.push({ id: 'gpt-work', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false });
    });

    const origEligibilityDesc = Object.getOwnPropertyDescriptor(balancer, 'signInEligibility');
    balancer.signInEligibility = async (_hub, thread) => {
      const s = await settings.load(_hub);
      return {
        settings: s,
        machine: 'hearth',
        accounts: s.accounts.filter(a => !a.paused && s.harnesses[a.provider]),
      };
    };
    t.after(() => {
      if (origEligibilityDesc) Object.defineProperty(balancer, 'signInEligibility', origEligibilityDesc);
      else delete balancer.signInEligibility;
    });

    let machineCallsDuringRetry = 0;
    let offline = false;
    const origCall = hub.call.bind(hub);
    hub.call = async (...args) => {
      if (offline) { machineCallsDuringRetry++; throw new Error('ECONNREFUSED'); }
      return origCall(...args);
    };

    let chooseMode = 'target-work';
    t.mock.method(balancer, 'choose', async () => {
      if (chooseMode === 'target-work') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'gpt-work', machine: 'hearth' }, disproved: false, signedIn: [] },
        };
      }
      if (chooseMode === 'promote') {
        return {
          provider: 'claude',
          account: { id: 'default-claude', provider: 'claude', name: 'default' },
          slot: 'heavy',
          signIn: { target: null, disproved: false, signedIn: ['default-claude'] },
        };
      }
      return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-local', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });

    // (10) Registered local label 'hearth' appears in both card and notice.
    let stored = await hub.thread(record.id);
    const card1 = stored.cards.find(c => c.blocker_type === 'sign_in');
    assert.match(card1.body, /on hearth in Settings → AI providers → Accounts → Sign in/);
    assert.match(stored._assistant_notices[0].text, /on hearth in Settings → AI providers → Accounts → Sign in/);

    // (9) Rename + new collision refreshes active card text without changing ID or duplicating notice.
    await settings.update(hub, s => {
      s.accounts.find(a => a.id === 'gpt-work').name = 'shared';
      s.accounts.push({ id: 'gpt-other', provider: 'gpt', name: 'shared', plan: 'unknown', weight: 1, paused: false });
    });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, card1.id);
    const refreshedCard = stored.cards.find(c => c.id === card1.id);
    assert.match(refreshedCard.body, /shared \(gpt-work\)/);
    assert.equal(stored._assistant_notices.length, 1);

    // (8) Dismiss, then pause while machine is offline -> local reconciliation closes occurrence before machine call.
    await hub.dismiss(record.id, card1.id);
    offline = true;
    chooseMode = 'none';
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-work').paused = true; });
    machineCallsDuringRetry = 0;
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);

    // Unpause and bring machine back online -> recurrence creates new card ID and new notice.
    offline = false;
    chooseMode = 'target-work';
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-work').paused = false; });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card2Id = stored.sessions[0].sign_in_request.card_id;
    assert.notEqual(card2Id, card1.id);
    assert.equal(stored._assistant_notices.length, 2);

    // Remove account while offline -> clears occurrence.
    offline = true;
    chooseMode = 'none';
    await settings.update(hub, s => { s.accounts = s.accounts.filter(a => a.id !== 'gpt-work'); });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card2Id).answered, true);

    // (11a) Alternate promotion closes request in same save.
    offline = false;
    await settings.update(hub, s => { s.accounts.push({ id: 'gpt-work', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false }); });
    chooseMode = 'target-work';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card3Id = stored.sessions[0].sign_in_request.card_id;
    chooseMode = 'promote';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].status, 'ready');
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card3Id).answered, true);

    // (11b) Stopping a waiting session closes its sign-in request in same save.
    const record2 = threads.emptyThread({ project: '/tmp/signin-stop', machine: 'hub' });
    await hub.save(record2);
    chooseMode = 'target-work';
    await hub.withThread(record2.id, async () => {
      await sessions.startSession(hub, await hub.thread(record2.id), { role: 'lead', brief: '', tier: 'top' });
    });
    let stoppedStored = await hub.thread(record2.id);
    const stopCardId = stoppedStored.sessions[0].sign_in_request.card_id;
    await hub.withThread(record2.id, async () => {
      const current = await hub.thread(record2.id);
      await sessions.stopManagedSession(hub, current, current.sessions[0]);
    });
    stoppedStored = await hub.thread(record2.id);
    assert.equal(stoppedStored.sessions[0].status, 'stopped');
    assert.equal(stoppedStored.sessions[0].sign_in_request, undefined);
    assert.equal(stoppedStored.cards.find(c => c.id === stopCardId).answered, true);
  });
});

test('sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const entry = Object.values(await hub.machines())[0];
    // Registry key 'hearth' differs from the entry's own name; the key is the label.
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hearth: { ...entry, name: 'Hearth Box' } }));
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port, secret_file: entry.secret_file }));
    await settings.update(hub, (s) => {
      s.assistant = 'on';
      s.lead_order = ['claude', 'gpt'];
    });
    const status = context.machine.status;
    const evidence = ({ claudeTool = 'ready', claude = 'signed_out', gpt = 'signed_out' }) => {
      status.claude = { installed: true, logged_in: claude === 'signed_in', tool_observation: claudeTool };
      status.codex = { installed: true, logged_in: gpt === 'signed_in', tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', logged_in: claude === 'signed_in', login_observation: claude },
        { id: 'default-gpt', cli: 'codex', logged_in: gpt === 'signed_in', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };
    const request = async (id) => {
      const stored = await hub.thread(id);
      const req = stored.sessions[0].sign_in_request;
      return { stored, req, card: req && stored.cards.find((c) => c.id === req.card_id) };
    };

    evidence({});
    const record = threads.emptyThread({ project: '/tmp/signin-integrated', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });
    let seen = await request(record.id);
    assert.equal(seen.stored.sessions[0].status, 'waiting');
    assert.deepEqual({ provider: seen.req.provider, account: seen.req.account, machine: seen.req.machine }, { provider: 'claude', account: 'default-claude', machine: 'hearth' });
    assert.match(seen.card.body, /default on hearth in Settings/);
    assert.doesNotMatch(seen.card.body, /Hearth Box/);
    assert.equal(seen.stored._assistant_notices.length, 1);
    const firstCard = seen.card.id;

    // The same evidence again keeps the same pair and adds no notice.
    usage.clearCache(hub);
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.equal(seen.card.id, firstCard);
    assert.equal(seen.stored._assistant_notices.length, 1);

    // The claude tool goes missing: the target moves to gpt, the old card closes, a new pair appears.
    evidence({ claudeTool: 'missing' });
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.deepEqual({ provider: seen.req.provider, account: seen.req.account }, { provider: 'gpt', account: 'default-gpt' });
    assert.notEqual(seen.card.id, firstCard);
    assert.equal(seen.stored.cards.find((c) => c.id === firstCard).answered, true);
    assert.equal(seen.stored.cards.filter((c) => c.blocker_type === 'sign_in' && !c.answered).length, 1);
    assert.match(seen.card.body, /on hearth in Settings/);
    assert.equal(seen.stored._assistant_notices.length, 2);

    // gpt signs in and has room: the lead starts and the request closes with its card.
    evidence({ claudeTool: 'missing', gpt: 'signed_in' });
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.notEqual(seen.stored.sessions[0].status, 'waiting');
    assert.equal(seen.req, undefined);
    assert.equal(seen.stored.cards.filter((c) => c.blocker_type === 'sign_in' && !c.answered).length, 0);
  });
});

test('sign-in requests: fresh fallback selection clears the request before preflight refusal', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const status = context.machine.status;

    await settings.update(hub, (s) => {
      s.assistant = 'on';
      s.lead_order = ['claude', 'gpt'];
    });
    const evidence = (claude, gpt, gptLoggedIn = gpt === 'signed_in') => {
      status.claude = { installed: true, logged_in: claude === 'signed_in', tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: gptLoggedIn, tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: claude },
        { id: 'default-gpt', cli: 'codex', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };

    evidence('signed_out', 'signed_out');
    const record = threads.emptyThread({ project: '/tmp/signin-fallback', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });
    const waiting = await hub.thread(record.id);
    const request = waiting.sessions[0].sign_in_request;
    assert.equal(request.account, 'default-claude');
    assert.equal(waiting.cards.find(c => c.id === request.card_id).answered, false);

    const now = new Date();
    await usage.record(hub, {
      account: 'default-claude',
      at: now.toISOString(),
      five_hour: { used: 100, resets_at: new Date(now.getTime() + 3600000).toISOString() },
    });
    // The original selection sees an admissible GPT account, and only unknown explicit evidence
    // for it. While that preflight is running, Claude signs in but has no room to start.
    evidence('signed_out', undefined, true);
    const originalCall = hub.call.bind(hub);
    t.mock.method(hub, 'call', async (machine, route, ...args) => {
      if (route === '/v1/preflight') {
        evidence('signed_in', undefined, true);
        throw new Error('fixture preflight refusal');
      }
      return originalCall(machine, route, ...args);
    });
    await assert.rejects(hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      const target = current.sessions[0];
      await sessions.startSession(hub, current, { ...target.pending_start, _waiting: target });
    }), /Codex preflight failed/);

    const stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === request.card_id).answered, true);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'codex_preflight' && !c.answered).length, 1);
  });
});

test('sign-in requests: fallback closes a different explicit target without offering it until retry', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const status = context.machine.status;
    await settings.update(hub, s => { s.assistant = 'on'; s.lead_order = ['claude', 'gpt']; });
    const evidence = (gpt, gptLoggedIn) => {
      status.claude = { installed: true, logged_in: false, tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: gptLoggedIn, tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };
    evidence('signed_out', false);
    const record = threads.emptyThread({ project: '/tmp/signin-fallback-target', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
    const initial = await hub.thread(record.id);
    const request = initial.sessions[0].sign_in_request;
    assert.equal(request.account, 'default-claude');
    const now = new Date();
    await usage.record(hub, { account: 'default-claude', at: now.toISOString(), five_hour: { used: 100, resets_at: new Date(now.getTime() + 3600000).toISOString() } });
    evidence(undefined, true);
    const originalCall = hub.call.bind(hub);
    t.mock.method(hub, 'call', async (machine, route, ...args) => {
      if (route === '/v1/preflight') {
        evidence('signed_out', false);
        throw new Error('fixture preflight refusal');
      }
      return originalCall(machine, route, ...args);
    });
    await assert.rejects(hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
    }), /Codex preflight failed/);
    let stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === request.card_id).answered, true);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'sign_in').length, 1);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'codex_preflight' && !c.answered).length, 1);
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.account, 'default-gpt');
    assert.notEqual(stored.sessions[0].sign_in_request.card_id, request.card_id);
  });
});

test('sign-in requests: suppressed fallback retains the same target and unknown evidence', async () => {
  const { reconcileSelection } = require('../app/signin-requests.js');
  const target = { provider: 'claude', account: 'default-claude', machine: 'hub' };
  const waiting = { sign_in_request: { ...target, card_id: 'card', active: true } };
  const thread = { cards: [{ id: 'card', answered: false }] };
  for (const selection of [{ wait: {}, signIn: { target } }, { wait: {}, signIn: {} }]) {
    assert.deepEqual(await reconcileSelection({}, thread, waiting, selection, { offerRequest: false }), { changed: false });
    assert.equal(waiting.sign_in_request.card_id, 'card');
    assert.equal(thread.cards[0].answered, false);
  }
});

test('sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains', async () => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => { s.lead_order = ['claude', 'gpt']; });
    const status = context.machine.status;
    const evidence = (claudeTool, gptTool) => {
      status.claude = { installed: claudeTool !== 'missing', logged_in: false, tool_observation: claudeTool };
      status.codex = { installed: true, logged_in: false, tool_observation: gptTool };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: 'signed_out' },
      ];
      usage.clearCache(hub);
    };
    for (const unavailable of ['missing', 'outdated']) {
      evidence('ready', 'ready');
      const record = threads.emptyThread({ project: `/tmp/signin-${unavailable}`, machine: 'hub' });
      await hub.save(record);
      await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
      let stored = await hub.thread(record.id);
      const cardId = stored.sessions[0].sign_in_request.card_id;
      evidence('failed', 'ready');
      await hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      });
      stored = await hub.thread(record.id);
      assert.equal(stored.sessions[0].sign_in_request.card_id, cardId);
      assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
      evidence(unavailable, 'failed');
      await hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      });
      stored = await hub.thread(record.id);
      const publicSession = sessions.publicSession(stored.sessions[0]);
      assert.equal(stored.sessions[0].sign_in_request, undefined);
      assert.equal(stored.cards.find(c => c.id === cardId).answered, true);
      assert.equal(publicSession.waiting_for_sign_in, undefined);
      assert.equal(publicSession.waiting_reason, 'no account has room');
    }
  });
});

test('sign-in requests: capacity loss clears the target despite an unknown fallback and can recur', async () => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => { s.lead_order = ['claude', 'gpt']; });
    const status = context.machine.status;
    const evidence = (gptTool) => {
      status.claude = { installed: true, logged_in: false, tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: false, tool_observation: gptTool };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: 'signed_out' },
      ];
      usage.clearCache(hub);
    };
    const retry = async (id) => hub.withThread(id, async () => {
      const current = await hub.thread(id);
      await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
    });
    evidence('ready');
    const record = threads.emptyThread({ project: '/tmp/signin-capacity', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
    let stored = await hub.thread(record.id);
    const cardId = stored.sessions[0].sign_in_request.card_id;
    evidence('failed');
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, cardId);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
    await usage.record(hub, { account: 'default-claude', at: new Date().toISOString(), week: { used: 100, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    usage.clearCache(hub);
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === cardId).answered, true);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_reason, 'no account has room');
    await usage.record(hub, { account: 'default-claude', at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    evidence('ready');
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.account, 'default-claude');
    assert.notEqual(stored.sessions[0].sign_in_request.card_id, cardId);
  });
});

test('usage event receipt time is captured before waiting for the thread lock', async (t) => {
  const now = Date.now(); t.mock.timers.enable({ apis: ['Date'], now });
  const hub = new Hub({ stateDir: await makeTemp('hub-receipt-') }); await hub.state.init();
  const sessions = require('../app/sessions.js');
  const originalEvent = sessions.event, originalRetry = sessions.retryWaiting;
  let received;
  try {
    sessions.event = async (_hub, _payload, receipt) => { received = receipt; return {}; };
    sessions.retryWaiting = async () => {};
    hub.withThread = async (_id, callback) => { t.mock.timers.setTime(now + 60000); return callback(); };
    await hub.event({ thread_id: 'queued', reading: { account: 'default-gpt' } });
    assert.equal(received, new Date(now).toISOString());
  } finally { sessions.event = originalEvent; sessions.retryWaiting = originalRetry; }
});

test('steady-state private-secret, queue-retry, quiet, live-restart, and pollDead ticks do zero archive reads above cache capacity', async () => {
  const dir = await makeTemp('hub-steady-archive-');
  const hub = new Hub({ stateDir: dir, maxCacheEntries: 5 });
  await hub.state.init();

  await hub.save({
    id: 'active-hot',
    title: 'Active Hot',
    archived: false,
    machine: 'hub',
    sessions: [{ name: 'wc-active-lead', role: 'lead', live: true, status: 'ready', queue: [] }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  for (let i = 0; i < 12; i += 1) {
    await fs.writeFile(
      hub.threadPath(`archived-${i}`),
      JSON.stringify({
        id: `archived-${i}`,
        title: `Archived ${i}`,
        archived: true,
        machine: 'hub',
        sessions: [{ name: `s-${i}`, role: 'lead', live: false, status: 'ended', queue: [{ text: 'old' }] }],
        private_secret_admissions: { a1: { admission_id: 'a1', state: 'waiting' } },
        cards: [],
        pinned: {},
        queues: {},
        sent: [],
      }),
    );
  }

  let listedCalls = 0;
  hub.call = async (machine, route, method) => {
    if (machine === 'hub' && route === '/v1/sessions' && method === 'GET') {
      listedCalls += 1;
      return [{ name: 'wc-active-lead', running: true, cli_session_id: 'remote-cli-1' }];
    }
    return {};
  };

  await hub.init();
  // One warm pollDead populates remote metadata on active-hot so steady-state pollDead is a pure read check.
  await hub.pollDead();
  assert.equal((await hub.threadSnapshot('active-hot')).sessions[0].cli_session_id, 'remote-cli-1');

  let readdirs = 0;
  let archiveStats = 0;
  let archiveReads = 0;
  let activeReads = 0;
  const origReaddir = fs.readdir;
  const origStat = fs.stat;
  const origRead = fs.readFile;
  fs.readdir = async (...args) => {
    if (String(args[0]).startsWith(hub.threadsDir)) readdirs += 1;
    return origReaddir(...args);
  };
  fs.stat = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir) && !target.endsWith('/active-hot.json')) archiveStats += 1;
    return origStat(...args);
  };
  fs.readFile = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir)) {
      if (target.endsWith('/active-hot.json')) activeReads += 1;
      else archiveReads += 1;
    }
    return origRead(...args);
  };

  try {
    const beforeListed = listedCalls;
    await require('../app/private-secrets.js').reconcileAll(hub);
    await hub.retryQueues();
    await require('../app/quiet.js').checkQuiet(hub);
    await require('../app/live-restart.js').reconcilePending(hub);
    // The four work-indexed sweeps touch neither the archive nor the idle active thread.
    assert.equal(activeReads, 0);

    await hub.pollDead();

    assert.equal(listedCalls, beforeListed + 1);
    assert.equal(readdirs, 0);
    assert.equal(archiveStats, 0);
    assert.equal(archiveReads, 0);
    // pollDead locks and reads only non-archived threads (1 active thread, 0 archived threads).
    assert.equal(activeReads, 1);
    assert.ok(hub.state.threadCache.size <= 5);
    const readsBeforeHotSnap = activeReads;
    assert.equal((await hub.threadSnapshot('active-hot')).title, 'Active Hot');
    assert.equal(activeReads, readsBeforeHotSnap);
  } finally {
    fs.readdir = origReaddir;
    fs.stat = origStat;
    fs.readFile = origRead;
    await hub.close();
  }
});

test('pollDead processes archived explicit post_verify cancellations without scanning idle archive', async () => {
  const dir = await makeTemp('hub-polldead-pv-cancel-');
  const hub = new Hub({ stateDir: dir, maxCacheEntries: 4 });
  await hub.state.init();

  for (let i = 0; i < 10; i += 1) {
    await fs.writeFile(
      hub.threadPath(`idle-arch-${i}`),
      JSON.stringify({
        id: `idle-arch-${i}`,
        archived: true,
        machine: 'hub',
        sessions: [{ name: `s-${i}`, role: 'lead', live: false, status: 'ended' }],
        cards: [],
        pinned: {},
        queues: {},
        sent: [],
      }),
    );
  }
  await hub.save({
    id: 'arch-cancel',
    archived: true,
    machine: 'hub',
    sessions: [
      { name: 'pv-1', role: 'verifier', live: true, status: 'ready', post_verify_card: 'card-1', post_verify_cancel_pending: true, unanswered_start: { body: {} }, queue: [] },
    ],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });

  const deletes = [];
  hub.call = async (_machine, route, method) => {
    if (method === 'DELETE') {
      deletes.push(route);
      return { ok: true };
    }
    return [];
  };

  await hub.init();

  let readdirs = 0;
  let idleArchiveReads = 0;
  const origReaddir = fs.readdir;
  const origRead = fs.readFile;
  fs.readdir = async (...args) => {
    if (String(args[0]).startsWith(hub.threadsDir)) readdirs += 1;
    return origReaddir(...args);
  };
  fs.readFile = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir) && target.includes('idle-arch-')) idleArchiveReads += 1;
    return origRead(...args);
  };

  try {
    await hub.pollDead();
    assert.equal(readdirs, 0);
    assert.equal(idleArchiveReads, 0);
    assert.deepEqual(deletes, ['/v1/sessions/pv-1']);
    const after = await hub.thread('arch-cancel');
    assert.equal(after.sessions[0].live, false);
    assert.equal(after.sessions[0].post_verify_cancel_pending, undefined);
    assert.equal(hub.threadWork.has('post_verify_cancel', 'arch-cancel'), false);
  } finally {
    fs.readdir = origReaddir;
    fs.readFile = origRead;
    await hub.close();
  }
});

test('scheduled queue, quiet, private-secret, and poll timers enforce non-overlap with failing and slow siblings and scope 404 pruning', async () => {
  const dir = await makeTemp('hub-scheduled-nonoverlap-');
  const intervals = new Map();
  const origSetInterval = global.setInterval;
  global.setInterval = (fn, ms) => {
    const handle = origSetInterval(fn, ms);
    if (!intervals.has(ms)) intervals.set(ms, []);
    intervals.get(ms).push(fn);
    return handle;
  };
  const hub = new Hub({ stateDir: dir, queueRetryInterval: 5123 });
  hub.privateSecretInterval = 3123;
  let slowQueueEntered, releaseSlowQueue;
  let slowSecretEntered, releaseSlowSecret;
  let slowPollEntered, releaseSlowPoll;
  try {
    await hub.state.init();
    await hub.save({
      id: 'fail-cand',
      archived: false,
      machine: 'missing-machine',
      sessions: [
        { name: 'w-fail', role: 'worker', live: true, ready: true, turn_ended: true, started_by: 'lead', owes_reply: true, quiet_check_at: '2020-01-01T00:00:00Z', queue: [{ text: 'hi' }] },
      ],
      private_secret_admissions: {
        a1: { admission_id: 'a1', state: 'waiting', machine: 'missing-machine', dispatch: { instance: 'i1', broker_deadline: 9999999999999 } },
      },
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
    await hub.save({
      id: 'slow-cand',
      archived: false,
      machine: 'hub',
      sessions: [
        { name: 'w-slow', role: 'worker', live: true, ready: true, turn_ended: true, started_by: 'lead', owes_reply: true, quiet_check_at: '2020-01-01T00:00:00Z', queue: [{ text: 'slow' }] },
      ],
      private_secret_admissions: {
        a2: { admission_id: 'a2', state: 'waiting', machine: 'hub', dispatch: { instance: 'i2', broker_deadline: 9999999999999 } },
      },
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });

    const slowQueueStarted = new Promise((r) => { slowQueueEntered = r; });
    const slowQueueGate = new Promise((r) => { releaseSlowQueue = r; });
    const slowSecretStarted = new Promise((r) => { slowSecretEntered = r; });
    const slowSecretGate = new Promise((r) => { releaseSlowSecret = r; });
    const slowPollStarted = new Promise((r) => { slowPollEntered = r; });
    const slowPollGate = new Promise((r) => { releaseSlowPoll = r; });

    let holdSlow = false;
    let queueSubmits = 0;
    let secretCalls = 0;
    let pollCalls = 0;
    hub.client.privateSecret = async (machine) => {
      if (machine === 'missing-machine') {
        const err = new Error('unknown machine');
        err.status = 404;
        throw err;
      }
      secretCalls += 1;
      if (holdSlow) {
        slowSecretEntered();
        await slowSecretGate;
      }
      return { ok: true, instance: 'i2', state: 'pending', code: '1234' };
    };
    hub.call = async (machine, route, method) => {
      if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
      if (machine === 'missing-machine') {
        const err = new Error('unknown machine');
        err.status = 404;
        throw err;
      }
      if (route.includes('/submit')) {
        queueSubmits += 1;
        if (holdSlow) {
          slowQueueEntered();
          await slowQueueGate;
        }
        return {};
      }
      if (route === '/v1/sessions' && method === 'GET') {
        pollCalls += 1;
        if (holdSlow) {
          slowPollEntered();
          await slowPollGate;
        }
        return [{ name: 'w-slow', running: true }];
      }
      return {};
    };

    await hub.init();
    await hub.privateSecretPromise;
    holdSlow = true;
    queueSubmits = 0;
    secretCalls = 0;
    pollCalls = 0;

    // Non-thread 404 from missing-machine must not prune fail-cand from threadWork.
    const queueTick = intervals.get(5123)[0];
    const secretTick = intervals.get(3123)[0];
    const pollTick = intervals.get(10_000)[0];

    queueTick();
    await slowQueueStarted;
    assert.equal(hub.queueRetryRuns.size, 1);
    queueTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(queueSubmits, 1);
    releaseSlowQueue();
    await Promise.all(hub.queueRetryRuns);

    secretTick();
    await slowSecretStarted;
    assert.ok(hub.privateSecretPromise);
    secretTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(secretCalls, 1);
    releaseSlowSecret();
    await hub.privateSecretPromise;

    pollTick();
    await slowPollStarted;
    assert.equal(hub.pollRuns.size, 1);
    pollTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(pollCalls, 1);
    releaseSlowPoll();
    await Promise.all(hub.pollRuns);

    await hub.close();

    assert.equal(hub.threadWork.has('queue_retry', 'fail-cand'), true);
    assert.equal(hub.threadWork.has('private_secret', 'fail-cand'), true);
  } finally {
    releaseSlowQueue?.();
    releaseSlowSecret?.();
    releaseSlowPoll?.();
    global.setInterval = origSetInterval;
    await hub.close();
  }
});

test('state deleteThread fires afterThreadDelete and removes thread from threadWork', async () => {
  const dir = await makeTemp('hub-delete-signal-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await hub.save({
    id: 'doomed',
    archived: false,
    machine: 'hub',
    sessions: [],
    asides: [],
    pending_cancels: ['turn-1'],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  assert.equal(hub.threadWork.has('aside_cancel', 'doomed'), true);

  const deleted = [];
  const prevDelete = hub.state.afterThreadDelete;
  hub.state.afterThreadDelete = (id) => {
    deleted.push(id);
    prevDelete?.(id);
  };

  await hub.state.deleteThread('doomed');
  assert.deepEqual(deleted, ['doomed']);
  assert.equal(hub.threadWork.has('aside_cancel', 'doomed'), false);
  await hub.close();
});

test('live HTTP GET /threads/:id/chat supports ETag 304, auth/404 guards, stub fields, and cross-thread dependencies', async () => {
  const binDir = await makeTemp('hub-fake-gh-');
  await fs.writeFile(
    path.join(binDir, 'gh'),
    `#!/bin/sh
case "$3" in
  */42) B=$(cat "${binDir}/b42"); O="${'a'.repeat(40)}" ;;
  */43) B=$(cat "${binDir}/b43"); O="${'b'.repeat(40)}" ;;
  *) B="main"; O="${'0'.repeat(40)}" ;;
esac
echo "{\\"number\\":42,\\"title\\":\\"PR\\",\\"state\\":\\"OPEN\\",\\"mergeStateStatus\\":\\"CLEAN\\",\\"statusCheckRollup\\":[],\\"author\\":{\\"login\\":\\"u\\"},\\"headRefName\\":\\"$B\\",\\"headRefOid\\":\\"$O\\",\\"baseRefName\\":\\"main\\",\\"isCrossRepository\\":false,\\"isDraft\\":false}"
`,
    { mode: 0o755 },
  );
  await withContext(async (context) => {
    const fetchChat = async (id, { token = context.server.token, ifNoneMatch } = {}) => {
      const url = new URL(`${context.server.url}/api/threads/${id}/chat`);
      if (token) url.searchParams.set('token', token);
      const headers = {};
      if (ifNoneMatch !== undefined) headers['if-none-match'] = ifNoneMatch;
      const res = await fetch(url, { headers });
      const buf = Buffer.from(await res.arrayBuffer());
      return {
        status: res.status,
        headers: res.headers,
        body: buf,
        json: buf.length ? JSON.parse(buf.toString('utf8')) : null,
      };
    };

    const parent = await thread(context, { title: 'Parent' });
    await fs.writeFile(path.join(binDir, 'b42'), `wc/${parent.id}`);
    const parentLead = parent.sessions[0].name;
    const stubCardRes = await card(context, parent.id, parentLead, {
      kind: 'stub',
      title: 'Stub Child',
      summary: 'Follow-up work',
      depends_on_parent: false,
    });
    assert.equal(stubCardRes.status, 202);
    const listRes = await api(context, '/threads');
    const childId = listRes.body.threads.find((t) => t.parent === parent.id)?.id;
    assert.ok(childId);

    // 1. Ordinary one-shot GET returns 200 with ETag, no-store, stub fields, and no private keys
    const r1 = await fetchChat(childId);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('cache-control'), 'no-store');
    assert.match(r1.headers.get('content-type') || '', /^application\/json/);
    const etag1 = r1.headers.get('etag');
    assert.ok(etag1);
    assert.equal(r1.json.thread.stub_text, 'Follow-up work');
    assert.deepEqual(r1.json.thread.stub_attachments, []);
    assert.equal(r1.json.thread._live_restart, undefined);
    assert.equal(r1.json.thread._assistant_notices, undefined);
    assert.equal(r1.json.thread.parent_pr_url, null);

    // 2. Repeated poll with matching If-None-Match returns empty 304
    const r2 = await fetchChat(childId, { ifNoneMatch: etag1 });
    assert.equal(r2.status, 304);
    assert.equal(r2.headers.get('cache-control'), 'no-store');
    assert.equal(r2.headers.get('etag'), etag1);
    assert.equal(r2.body.length, 0);

    // 3. Bad auth and missing thread never return 304 even with matching/wildcard If-None-Match
    const badAuth = await fetchChat(childId, { token: 'wrong-token', ifNoneMatch: '*' });
    assert.ok(badAuth.status === 401 || badAuth.status === 403);
    const missing = await fetchChat('no-such-thread', { ifNoneMatch: '*' });
    assert.equal(missing.status, 404);

    // 4. Cross-thread dependency (parent done card PR) invalidates child without writing child
    const doneRes = await card(context, parent.id, parentLead, {
      kind: 'done',
      title: 'Parent finished.',
      can_do: ['Merge'],
      left_as_is: ['None'],
      pr_url: 'https://github.com/o/r/pull/42',
      head: 'a'.repeat(40),
    });
    assert.equal(doneRes.status, 202, JSON.stringify(doneRes.body));
    const r3 = await fetchChat(childId, { ifNoneMatch: etag1 });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.thread.parent_pr_url, 'https://github.com/o/r/pull/42');
    const r4 = await fetchChat(childId, { ifNoneMatch: r3.headers.get('etag') });
    assert.equal(r4.status, 304);
    assert.equal(r4.body.length, 0);

    // 5. Cross-thread assistant notice write and deletion without writing assistant thread
    await api(context, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const assistantRes = await api(context, '/assistant');
    assert.equal(assistantRes.status, 200);
    const assistantId = assistantRes.body.thread;
    const a1 = await fetchChat(assistantId);
    assert.equal(a1.status, 200);
    const aEtag1 = a1.headers.get('etag');
    const a2 = await fetchChat(assistantId, { ifNoneMatch: aEtag1 });
    assert.equal(a2.status, 304);

    const src = await thread(context, { title: 'Notice Source' });
    await fs.writeFile(path.join(binDir, 'b43'), `wc/${src.id}`);
    const srcDone = await card(context, src.id, src.sessions[0].name, {
      kind: 'done',
      title: 'Source done.',
      can_do: ['Merge'],
      left_as_is: ['None'],
      pr_url: 'https://github.com/o/r/pull/43',
      head: 'b'.repeat(40),
    });
    assert.equal(srcDone.status, 202);
    const a3 = await fetchChat(assistantId, { ifNoneMatch: aEtag1 });
    assert.equal(a3.status, 200);
    assert.ok(a3.json.items.some((item) => item.type === 'notice' && item.thread === src.id));
    const aEtag2 = a3.headers.get('etag');
    const a4 = await fetchChat(assistantId, { ifNoneMatch: aEtag2 });
    assert.equal(a4.status, 304);
    assert.equal(a4.body.length, 0);
  }, { env: { PATH: `${binDir}:${process.env.PATH}` } });
});

test('Hub conditionalChat skips assembly/serialization on repeated large 304s, preserves handoff/transcript locks, and cleans up on close', async () => {
  const { PassThrough } = require('node:stream');
  const chatModule = require('../app/chat.js');
  const chatCacheModule = require('../app/chat-cache.js');
  const { handle: handleRoute } = require('../app/routes.js');
  const dir = await makeTemp('hub-cond-chat-');
  const worktree = path.join(dir, 'repo');
  await fs.mkdir(path.join(worktree, 'docs', 'plans', 'large-slug'), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs', 'plans', 'large-slug', 'PLAN.md'), '---\nstatus: planning\n---\n');
  const hub = new Hub({ stateDir: dir });

  const largeLines = Array.from({ length: 200 }, (_, i) => JSON.stringify({
    type: 'user',
    origin: { kind: 'human' },
    timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
    message: { content: `msg-${i}-${'x'.repeat(200)}` },
  })).join('\n');

  await hub.save({
    id: 'large-t',
    archived: false,
    machine: 'm',
    project: worktree,
    worktree,
    slug: 'large-slug',
    sessions: [{ name: 'wc-large-t-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z' }],
    asides: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  await hub.save({
    id: 'assistant-t',
    assistant: true,
    archived: false,
    machine: 'm',
    sessions: [],
    asides: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  for (let i = 0; i < 10; i++) {
    await hub.save({
      id: `arch-${i}`,
      archived: true,
      machine: 'm',
      sessions: [],
      asides: [],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
  }

  await hub.init();
  assert.equal(hub.assistantNotices.isReady(), true);

  hub.call = async (_m, route) => (
    route.includes('?known=g1:') ? { unchanged: true, gen: 'g1', end: 200 } : { gen: 'g1', end: 200, data: largeLines }
  );

  let assembleCount = 0;
  let serializeCount = 0;
  let chatThreadLockCount = 0;
  let transcriptReadLockCount = 0;
  const origAssemble = chatModule.assembleChatFromDeps;
  const origSerialize = chatCacheModule.serializeChatResponse;
  const origWithChatThread = hub.withChatThread.bind(hub);
  const origWithTranscriptRead = hub.withTranscriptRead.bind(hub);
  hub.withChatThread = (id, op) => { chatThreadLockCount += 1; return origWithChatThread(id, op); };
  hub.withTranscriptRead = (id, op) => { transcriptReadLockCount += 1; return origWithTranscriptRead(id, op); };

  const invoke = async (id, ifNoneMatch) => {
    const req = Object.assign(new PassThrough(), {
      method: 'GET',
      headers: ifNoneMatch ? { 'if-none-match': ifNoneMatch } : {},
    });
    req.end();
    let status = 0;
    let headers = {};
    const chunks = [];
    const res = {
      writeHead(code, hdrs) { status = code; headers = hdrs; },
      end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); },
    };
    await handleRoute(hub, req, res, new URL(`http://127.0.0.1/wheelchair/api/threads/${id}/chat`));
    return { status, headers, body: Buffer.concat(chunks) };
  };

  try {
    // Spy on hub.chatCache / conditionalChat via hub.conditionalChat
    const origCond = hub.conditionalChat.bind(hub);
    hub.conditionalChat = async (id, opts) => {
      const res = await origCond(id, opts);
      if (!res.cacheHit && res.status === 200) assembleCount += 1;
      if (res.status === 200 && !res.cacheHit) serializeCount += 1;
      return res;
    };

    const first = await invoke('large-t');
    assert.equal(first.status, 200);
    assert.equal(assembleCount, 1);
    assert.equal(serializeCount, 1);
    assert.equal(transcriptReadLockCount, 1);
    assert.equal(chatThreadLockCount, 0);

    for (let i = 0; i < 5; i++) {
      const hit = await invoke('large-t', first.headers.etag);
      assert.equal(hit.status, 304);
      assert.equal(hit.body.length, 0);
    }
    assert.equal(assembleCount, 1);
    assert.equal(serializeCount, 1);

    // Preserves withChatThread when runningHandoffOps has id
    hub.handoffStatus.set('large-t', { branch: 'wc/large-t', repository: 'github.com/o/r', dirty: true });
    const withHandoffStatus = await invoke('large-t', first.headers.etag);
    assert.equal(withHandoffStatus.status, 200);
    hub.runningHandoffOps.add('large-t');
    await invoke('large-t', withHandoffStatus.headers.etag);
    assert.equal(chatThreadLockCount, 2);
    hub.runningHandoffOps.delete('large-t');

    // Assistant 304 poll does zero readdir calls on the archive
    await require('../app/settings.js').update(hub, (s) => { s.assistant = 'on'; });
    const aFirst = await invoke('assistant-t');
    assert.equal(aFirst.status, 200);
    const origReaddir = fs.readdir;
    let readdirs = 0;
    fs.readdir = async (...args) => { readdirs += 1; return origReaddir(...args); };
    try {
      const aHit = await invoke('assistant-t', aFirst.headers.etag);
      assert.equal(aHit.status, 304);
      assert.equal(readdirs, 0);
    } finally {
      fs.readdir = origReaddir;
    }

    // Cross-thread notice write + deleteThread invalidates assistant chat without writing assistant-t
    await hub.save({
      id: 'notice-src',
      archived: false,
      machine: 'm',
      project: '/tmp/p',
      sessions: [{ name: 'wc-notice-src-lead', role: 'lead', cli: 'claude', live: true }],
      asides: [],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
    await hub.updateThread('notice-src', (t) => { t.cards.push({ id: 'done-src-1', kind: 'done' }); });
    const aWrite = await invoke('assistant-t', aFirst.headers.etag);
    assert.equal(aWrite.status, 200);
    assert.ok(JSON.parse(aWrite.body.toString('utf8')).items.some((i) => i.type === 'notice' && i.thread === 'notice-src'));
    await hub.state.deleteThread('notice-src');
    const aDelete = await invoke('assistant-t', aWrite.headers.etag);
    assert.equal(aDelete.status, 200);
    assert.equal(JSON.parse(aDelete.body.toString('utf8')).items.some((i) => i.type === 'notice' && i.thread === 'notice-src'), false);

    // Preserve one-shot hub.chat() contract
    const direct = await hub.chat('large-t');
    assert.equal(direct.items.length, 200);
    assert.equal(direct.thread.stub_text, undefined);

    await hub.close();
    assert.equal(hub.chatCache.stats().entries, 0);
    assert.equal(hub.assistantNotices.isReady(), false);
  } finally {
    chatModule.assembleChatFromDeps = origAssemble;
    chatCacheModule.serializeChatResponse = origSerialize;
    if (!hub.closed) await hub.close();
  }
});

test('typing batch admission bounds text, entries and identity', () => {
  const { validate } = require('../app/typing.js');
  const batch = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'generation', revision: 0, seq: 1, entries: [{ text: '-;\\🙂' }, { key: 'Enter' }] };
  assert.doesNotThrow(() => validate(batch));
  assert.doesNotThrow(() => validate({ ...batch, op: 'release', cancel: true }));
  assert.throws(() => validate({ ...batch, cancel: true }), { status: 400 });
  assert.throws(() => validate({ ...batch, op: 'release', cancel: false }), { status: 400 });
  for (const bad of [
    { entries: [{ text: 'a\nb' }] }, { entries: [{ text: 'x'.repeat(4097) }] },
    { entries: Array.from({ length: 65 }, () => ({ key: 'Enter' })) },
    { entries: [{ key: ';' }] }, { seq: 0 }, { view: '../bad' },
  ]) assert.throws(() => validate({ ...batch, ...bad }), { status: 400 });
});

test('typing dispatch starts without waiting for the thread lock and rechecks membership', async () => {
  const { dispatch } = require('../app/typing.js');
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'Enter' }] };
  const record = { id: 'id', machine: 'hub', sessions: [{ name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1 }] };
  const reached = [];
  const hub = {
    threadBySession: async () => structuredClone(record),
    threadSnapshot: async () => structuredClone(record),
    withThread: () => { throw new Error('thread lock taken'); },
    client: { preparePassThrough: async (_machine, _route, _method, input) => () => { reached.push(input); return Promise.resolve({ status: 200, body: { ok: true } }); } },
  };
  const start = performance.now();
  assert.equal((await dispatch(hub, 'wc-test-lead', body)).status, 200);
  const cancellation = { ...body, op: 'release', cancel: true };
  assert.equal((await dispatch(hub, 'wc-test-lead', cancellation)).status, 200);
  assert.deepEqual(reached, [body, cancellation]);
  assert.ok(performance.now() - start < 1000);
  record.sessions[0].pane_generation = 2;
  await assert.rejects(dispatch(hub, 'wc-test-lead', body), { status: 409 });
});

test('typing rechecks lifecycle after machine credentials are prepared', async () => {
  const { dispatch } = require('../app/typing.js');
  const body = { op: 'status', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
  for (const mutate of [r => { r.archived = true; }, r => { r.handed_off = true; }, r => { r.sessions[0].live = false; }, r => { r.sessions[0].session_instance = 'replacement'; }]) {
    const record = { id: 'id', machine: 'hub', sessions: [{ name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1 }] };
    let sent = false;
    const hub = { threadBySession: async () => structuredClone(record), threadSnapshot: async () => structuredClone(record),
      client: { preparePassThrough: async () => { mutate(record); return () => { sent = true; return Promise.resolve({ status: 200, body: {} }); }; } } };
    await assert.rejects(dispatch(hub, 'wc-test-lead', body), { status: 409 });
    assert.equal(sent, false);
  }
});

test('exact transferred receipt preserves the original outside dispatch and refuses stale actions', async () => {
  const transfers = require('../app/typing-transfers.js');
  const sessions = require('../app/sessions.js');
  const leadInput = require('../app/lead-input.js');
  const first = { id: 'first', at: '2026-01-01T00:00:00Z', text: 'same', source: 'user', submit_id: 'submit-first', _lead_input: { id: 'submit-first', protocol: 'enrolled', state: 'possible_dispatch', session_instance: 'instance', pane_generation: 1 } };
  const second = { id: 'second', at: '2026-01-01T00:00:01Z', text: 'same', source: 'user' };
  const lead = { name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [first, second] };
  const thread = { id: 'test', machine: 'hub', sessions: [lead], queues: { [lead.name]: lead.queue } };
  const hub = { call: async () => ({ id: 'submit-first', disposition: 'accepted', terminal_transferred: true }) };
  const result = await leadInput.reconcileSessionReceipts(hub, thread, lead);
  assert.equal(result.changed, true);
  assert.deepEqual(lead.queue.map(item => item.id), ['second']);
  assert.equal(thread._typing_transferred[0].entry._lead_input.id, 'submit-first');
  assert.deepEqual(transfers.rows(thread, lead.name), [{ id: 'first', at: first.at, text: 'same', source: 'user', terminal_transferred: true }]);
  await assert.rejects(sessions.takeBack(hub, thread, { id: 'first' }), { status: 409 });
  await assert.rejects(sessions.sendNow(hub, thread, first.at), { status: 409 });
  assert.equal(second.send_now_priority, undefined);
});

test('legacy running state cannot settle an exact transferred submission', async () => {
  const recovery = require('../app/lead-recovery.js');
  const entry = { id: 'old', source: 'user', text: 'same', submit_id: 'submit-old', _lead_input: { id: 'submit-old', protocol: 'legacy' } };
  const target = { name: 'wc-test-lead', role: 'lead', queue: [entry] };
  const thread = { machine: 'hub', sessions: [target], queues: { [target.name]: target.queue } };
  const hub = { call: async () => ({ submission: { id: 'submit-old', state: 'running', terminal_transferred: true } }) };
  assert.deepEqual(await recovery.reconcileLegacySubmit(hub, thread, target, entry), { changed: true, unresolved: false });
  assert.equal(target.queue.length, 0);
  assert.equal(thread._typing_transferred[0].entry.text, 'same');
  assert.equal(thread.sent, undefined);
});

test('a stale thread save cannot revive a transferred attempt or expose its receipt', () => {
  const transfers = require('../app/typing-transfers.js');
  const { serializeChatJson } = require('../app/chat-cache.js');
  const entry = { id: 'old', submit_id: 'private-submit', text: 'retained', source: 'user', _lead_input: { id: 'private-submit' } };
  const previous = { _typing_transferred: [{ session: 'lead', entry }] };
  const stale = { sessions: [{ name: 'lead', queue: [structuredClone(entry)] }], queues: { lead: [structuredClone(entry)] } };
  transfers.protect(previous, stale);
  assert.equal(stale.sessions[0].queue.length, 0);
  assert.equal(stale.queues.lead.length, 0);
  assert.equal(stale._typing_transferred[0].entry.text, 'retained');
  assert.doesNotMatch(serializeChatJson(stale), /private-submit|_typing_transferred/);
});

test('first typing batch reaches the machine while an unrelated hub thread lock is held', async t => {
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-contention-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-fixture-lead', id = 'typing-fixture';
  await hub.save({ id, machine: 'hub', cards: [], pinned: {}, sent: [], queues: {}, sessions: [
    { name, role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [] },
  ] });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let locked;
  const entered = new Promise(resolve => { locked = resolve; });
  const work = hub.withThread(id, async () => { locked(); await held; });
  await entered;
  const update = hub.updateThread.bind(hub);
  let admissionWrites = 0, reachedAt;
  hub.updateThread = (...args) => { admissionWrites++; return update(...args); };
  hub.client.preparePassThrough = async () => () => { reachedAt = performance.now(); return Promise.resolve({ status: 200, body: { ok: true } }); };
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 0, seq: 1, entries: [{ key: 'Enter' }] };
  let deadline;
  try {
    for (const risk of [false, true]) {
      if (risk) await update(id, thread => {
        thread.sessions[0].queue = [{ id: 'at-risk', submit_id: 'contended-attempt', source: 'user', text: 'original' }];
      });
      const started = performance.now();
      const result = await Promise.race([
        dispatch(hub, name, { ...body, seq: risk ? 2 : 1 }),
        new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('typing waited for lock')), 1000); }),
      ]);
      clearTimeout(deadline);
      assert.equal(result.status, 200);
      assert.ok(hub.isThreadLocked(id));
      assert.equal(admissionWrites, risk ? 1 : 0);
      assert.equal((await hub.threadSnapshot(id))._typing_admissions?.[0]?.submit_id, risk ? 'contended-attempt' : undefined);
      t.diagnostic(`first key while thread lock held: risk=${risk}, admission writes=${admissionWrites}, machine arrival=${(reachedAt - started).toFixed(2)} ms`);
    }
  } finally { clearTimeout(deadline); hub.closed = true; release(); await work; }
});

test('archive retains only the admitted exact attempt while a manual reply is held', async t => {
  const archive = require('../app/archive-confirmed.js');
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-archive-'), codeVersion: '' });
  await hub.state.init(); hub.archiveAutoSchedule = false;
  const entry = { id: 'entry', at: '2026-01-01T00:00:00Z', source: 'user', text: 'original', submit_id: 'submit', _lead_input: { id: 'submit', protocol: 'enrolled', state: 'possible_dispatch', session: 'wc-archive-lead', session_instance: 'instance', pane_generation: 1, machine: 'hub' } };
  const paused = { ...entry, id: 'paused', submit_id: 'paused-submit', text: 'waiting', _lead_input: { ...entry._lead_input, id: 'paused-submit', state: 'no_effect', typing_refusal: true } };
  const target = { name: 'wc-archive-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [entry, paused] };
  const thread = { id: 'archive-test', machine: 'hub', sessions: [target], queues: { [target.name]: target.queue }, cards: [], pinned: {}, sent: [] };
  await hub.save(thread);
  let finish, keyArrived, replied = false;
  const arrived = new Promise(resolve => { keyArrived = resolve; });
  const reply = new Promise(resolve => { finish = resolve; }).then(() => { replied = true; return { status: 200 }; });
  hub.client.preparePassThrough = async () => () => { keyArrived(); return reply; };
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'Enter' }] };
  const key = dispatch(hub, target.name, body);
  try {
    await Promise.race([arrived, key.then(() => assert.fail('manual request returned before the held reply'))]);
    const started = performance.now();
    await archive.confirm(hub, thread.id, { confirmation_id: 'confirmation-1', incarnation: archive.incarnationOf(thread) });
    assert.equal(replied, false);
    const saved = await hub.thread(thread.id);
    assert.deepEqual(saved._typing_admissions.map(attempt => attempt.submit_id), ['submit']);
    assert.equal(saved._typing_transferred[0].entry.text, 'original');
    assert.equal(saved._typing_transferred[0].entry._lead_input.session_instance, 'instance');
    assert.equal(archive.lateEvidence(saved, { type: 'turn-ended', session: target.name, submission: { id: 'submit', state: 'done' } }), false);
    assert.deepEqual(saved._archived_queue.map(item => [item.id, item.state, Boolean(item._typing_admission)]), [['paused', 'unsent', false]]);
    await assert.rejects(dispatch(hub, target.name, { ...body, seq: 2 }), { status: 409 });
    t.diagnostic(`Archive committed in ${(performance.now() - started).toFixed(2)} ms while manual reply was held; exact submit retained, paused-submit outside fence`);
  } finally { hub.closed = true; finish(); await key; }
});

test('a transferred in-flight receipt frees the slot for later identical chat', async () => {
  const sessions = require('../app/sessions.js');
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-receipt-order-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-order-lead', id = 'order-fixture';
  const lead = { name, role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', live: true, ready: true, turn_ended: true, session_instance: 'instance', pane_generation: 1,
    _lead_input_enrollment: { id: 'enrollment', session: name, state: 'committed', protocol: 1 },
    queue: [{ id: 'old', source: 'user', text: 'identical', at: '2026-01-01T00:00:00Z' }, { id: 'later', source: 'user', text: 'identical', at: '2026-01-01T00:00:01Z' }] };
  await hub.save({ id, machine: 'hub', active_lead: name, sessions: [lead], queues: { [name]: lead.queue }, cards: [], pinned: {}, sent: [] });
  let releaseVerification;
  const verification = new Promise(resolve => { releaseVerification = resolve; });
  const receipts = new Map(), writes = [];
  let draft = false, owned = false;
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && route.includes('/receipts/')) return receipts.get(decodeURIComponent(route.split('/').pop()));
    if (method === 'GET' && route.startsWith('/v1/lead-input/')) return { protocol: 1, enrolled: true, session_instance: 'instance', pane_generation: 1, account: lead.account, idle_boundary: 'idle' };
    if (method === 'POST' && route.endsWith('/submit')) {
      if (owned || draft) { const error = new Error('typing pauses delivery'); error.status = 409; error.code = owned ? 'typing_paused' : 'typing_draft'; throw error; }
      writes.push({ id: body.id, text: body.text });
      const receipt = { id: body.id, disposition: 'accepted', turn_id: `turn-${body.id}`, turn_state: 'ended' };
      receipts.set(body.id, receipt);
      if (writes.length === 1) { draft = true; await verification; }
      return structuredClone(receipt);
    }
    throw new Error(`unexpected machine route ${method} ${route}`);
  };
  hub.client.preparePassThrough = async (_machine, _route, _method, body) => async () => {
    if (body.op === 'batch') { owned = true; receipts.get(writes[0].id).terminal_transferred = true; draft = false; }
    if (body.op === 'release') owned = false;
    return { status: 200, body: { ok: true } };
  };
  const oldWake = sessions.wakeOrdinary(hub, id, name);
  const identity = { session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
  const started = performance.now();
  try {
    await waitForHubEffect(() => writes.length === 1, 'first receipt verification held');
    await dispatch(hub, name, { ...identity, op: 'batch', seq: 1, entries: [{ key: 'C-u' }] });
    await waitForHubEffect(async () => (await hub.thread(id))._typing_transferred?.length === 1, 'transferred receipt retained');
    await dispatch(hub, name, { ...identity, op: 'release' });
    await waitForHubEffect(() => writes.length === 2, 'later identical input reaches machine');
    assert.deepEqual(writes.map(item => withoutAppTrailer(item.text)), ['identical', 'identical']);
    assert.notEqual(writes[0].id, writes[1].id);
    assert.ok(performance.now() - started < 10000);
    releaseVerification();
    await oldWake;
    const saved = await hub.thread(id);
    assert.equal(saved._typing_transferred[0].entry.text, 'identical');
    assert.equal(saved._typing_transferred[0].entry.submit_id, writes[0].id);
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.equal(writes.length, 2);
  } finally { releaseVerification(); await oldWake.catch(() => {}); hub.closed = true; }
});

test('live hub keeps transferred receipt uncertain while later identical chat is delivered', async t => {
  const http = require('node:http');
  const dir = await makeTemp('typing-live-hub-');
  const receipts = new Map(), writes = [], calls = [];
  let oldReturned = false;
  let draft = false, owned = false, releaseVerification;
  const verification = new Promise(resolve => { releaseVerification = resolve; });
  const secret = 'typing-fixture-secret';
  const machine = http.createServer(async (req, res) => {
    const answer = (status, body) => { if (!res.destroyed) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); } };
    if (req.headers['x-wheelchair-machine-secret'] !== secret) return answer(401, { error: 'unauthorized' });
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const url = new URL(req.url, 'http://fixture');
    calls.push({ method: req.method, path: url.pathname, op: input.op, id: input.id });
    if (req.method === 'GET' && url.pathname.includes('/receipts/')) return answer(200, receipts.get(decodeURIComponent(url.pathname.split('/').pop())) || { disposition: 'absent' });
    if (req.method === 'GET' && url.pathname.startsWith('/v1/lead-input/')) return answer(200, { protocol: 1, enrolled: true, session_instance: 'instance', pane_generation: 1, account: 'default-gpt', idle_boundary: 'idle' });
    if (req.method === 'POST' && url.pathname.endsWith('/typing')) {
      assert.equal(input.session_instance, 'instance'); assert.equal(input.pane_generation, 1);
      assert.equal(input.epoch, 'boot'); assert.equal(input.view, 'view'); assert.equal(input.generation, 'gen');
      if (input.op === 'acquire') { assert.equal(input.revision, 0); owned = true; }
      if (input.op === 'batch') { assert.equal(owned, true); assert.equal(input.revision, 1); receipts.get(writes[0].id).terminal_transferred = true; draft = false; }
      if (input.op === 'release') { assert.equal(owned, true); assert.equal(input.revision, 1); owned = false; }
      return answer(200, { ok: true, typing: { session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision: 1, state: owned ? 'owned' : 'idle' } });
    }
    if (req.method === 'POST' && url.pathname.endsWith('/submit')) {
      if (owned || draft) { calls.at(-1).declined = owned ? 'typing_paused' : 'typing_draft'; return answer(409, { error: 'typing holds delivery', code: calls.at(-1).declined }); }
      writes.push({ id: input.id, text: input.text });
      const receipt = { id: input.id, disposition: 'accepted', turn_id: `turn-${input.id}`, turn_state: 'ended' };
      receipts.set(input.id, receipt);
      if (writes.length === 1) { draft = true; const stale = structuredClone(receipt); await verification; oldReturned = true; return answer(200, stale); }
      return answer(200, receipt);
    }
    if (url.pathname === '/v1/sessions') return answer(200, [{ name: 'wc-aaaaaaaaaaaa-lead', thread_id: 'aaaaaaaaaaaa', managed: true, running: true, status: 'ready', session_instance: 'instance', pane_generation: 1 }]);
    if (url.pathname === '/v1/status') return answer(200, { accounts: [] });
    return answer(404, { error: 'not found' });
  });
  await new Promise(resolve => machine.listen(0, '127.0.0.1', resolve));
  const name = 'wc-aaaaaaaaaaaa-lead', id = 'aaaaaaaaaaaa';
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.address().port, secret } }));
  const seed = new Hub({ stateDir: dir, codeVersion: '' }); await seed.state.init();
  await seed.state.saveSettings({ assistant: 'on', agy_order_split: true });
  const lead = { name, role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', live: true, ready: true, turn_ended: true, session_instance: 'instance', pane_generation: 1, queue: [], _lead_input_enrollment: { id: 'enrollment', session: name, state: 'committed', protocol: 1 } };
  await seed.save({ id, machine: 'hub', assistant: true, active_lead: name, sessions: [lead], queues: { [name]: [] }, cards: [], pinned: {}, sent: [] });
  let server;
  const started = performance.now();
  try {
    server = await startServer({ stateDir: dir });
    const context = { server };
    const first = api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'identical' } });
    await waitForHubEffect(() => writes.length === 1, 'live hub first submission');
    const second = await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'identical' } });
    assert.equal(second.status, 202);
    const identity = { session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, revision: 0, op: 'acquire' } })).status, 200);
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, op: 'batch', seq: 1, entries: [{ key: 'C-u' }] } })).status, 200);
    const file = path.join(dir, 'threads', `${id}.json`);
    await waitForHubEffect(async () => JSON.parse(await fs.readFile(file, 'utf8'))._typing_transferred?.length === 1, 'live hub transfer persisted');
    await waitForHubEffect(() => calls.some(call => call.declined === 'typing_paused'), 'live hub pause refusal');
    const pausedId = calls.find(call => call.declined === 'typing_paused').id;
    const beforeRelease = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(beforeRelease.sessions[0].queue[0].submit_id, pausedId);
    await waitForHubEffect(async () => {
      const chat = (await api(context, `/threads/${id}/chat`)).body;
      return chat.thread?.queues?.[name]?.some(row => row.text === 'identical' && row.terminal_transferred === true);
    }, 'public retained original');
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, op: 'release' } })).status, 200);
    await waitForHubEffect(() => writes.length === 2, 'live hub later identical submission');
    assert.notEqual(writes[0].id, writes[1].id);
    assert.equal(writes[1].id, pausedId, 'retry keeps its refused reservation');
    assert.equal(oldReturned, false, 'later dispatch precedes old verdict');
    await waitForHubEffect(async () => {
      const state = JSON.parse(await fs.readFile(file, 'utf8'));
      return state.sent?.some(item => item.submit_id === writes[1].id) && !state.sessions[0].queue.length;
    }, 'live hub later receipt settled');
    await waitForHubEffect(async () => {
      const chat = (await api(context, `/threads/${id}/chat`)).body;
      const rows = chat.thread?.queues?.[name] || [];
      return rows.length === 1 && rows[0].text === 'identical' && rows[0].terminal_transferred === true;
    }, 'public original held and later queue removed');
    const laterSettledAt = performance.now();
    releaseVerification();
    assert.equal((await first).status, 202);
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(saved._typing_transferred[0].entry.text, 'identical');
    assert.equal(saved._typing_transferred[0].entry.submit_id, writes[0].id);
    assert.equal(saved._typing_transferred[0].session, name);
    assert.equal(saved._typing_transferred[0].machine, 'hub');
    assert.equal(saved._typing_transferred[0].session_instance, 'instance');
    assert.equal(saved._typing_transferred[0].pane_generation, 1);
    assert.deepEqual(writes.map(item => withoutAppTrailer(item.text)), ['identical', 'identical']);
    const ops = calls.filter(call => call.op).map(call => call.op);
    assert.deepEqual(ops, ['acquire', 'batch', 'release']);
    const refused = calls.findIndex(call => call.declined === 'typing_paused');
    const released = calls.findIndex(call => call.op === 'release');
    const retried = calls.findIndex((call, index) => index > released && call.path.endsWith('/submit') && call.id === pausedId);
    assert.ok(refused < released && released < retried, 'release wakes the same refused reservation');
    assert.ok(performance.now() - started < 15000);
    t.diagnostic(JSON.stringify({
      manual_ops: ops, first_submit: writes[0].id, pause_refused: pausedId, later_settled: writes[1].id,
      later_settled_ms: Number((laterSettledAt - started).toFixed(2)),
      old_reply_ms: Number((performance.now() - started).toFixed(2)), old_held: saved._typing_transferred[0].entry.submit_id,
    }));
  } finally {
    releaseVerification();
    if (server) await server.stop();
    await new Promise(resolve => machine.close(resolve));
  }
});

test('legacy worker retries a typing refusal using the same reservation', async () => {
  const sessions = require('../app/sessions.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-legacy-retry-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-fixture-worker', id = 'legacy-retry';
  const worker = { name, role: 'worker', cli: 'codex', live: true, ready: true, turn_ended: true,
    session_instance: 'instance', pane_generation: 1, queue: [{ id: 'entry', source: 'user', text: 'hello', at: '2026-01-01T00:00:00Z' }] };
  await hub.save({ id, machine: 'hub', sessions: [worker], queues: { [name]: worker.queue }, cards: [], pinned: {}, sent: [] });
  const calls = [];
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && route.endsWith('/message-start/v1/capability')) throw Object.assign(new Error('not found'), { status: 404 });
    assert.equal(method, 'POST'); assert.ok(route.endsWith('/submit'));
    calls.push(body);
    if (calls.length === 1) throw Object.assign(new Error('manual draft remains'), { status: 409, code: 'typing_draft' });
    return { ok: true };
  };
  try {
    await sessions.wakeOrdinary(hub, id, name);
    const held = await hub.thread(id);
    assert.equal(held.sessions[0].queue[0]._lead_input.typing_refusal, true);
    assert.equal(held.sessions[0].delivery_error.code, 'typing_draft');
    await sessions.wakeOrdinary(hub, id, name);
    const saved = await hub.thread(id);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].submit_id, calls[1].submit_id);
    assert.equal(saved.sessions[0].queue.length, 0);
  } finally { hub.closed = true; }
});

test('manual transfer reconciliation does not reserve a later queue entry', async () => {
  const sessions = require('../app/sessions.js');
  const transfers = require('../app/typing-transfers.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-reconcile-reservation-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-reconcile-worker', id = 'reconcile-reservation';
  const worker = { name, role: 'worker', cli: 'codex', live: true, ready: true, turn_ended: true,
    session_instance: 'instance', pane_generation: 1, queue: [{ id: 'later', source: 'user', text: 'later', at: '2026-01-01T00:00:00Z' }] };
  await hub.save({ id, machine: 'hub', sessions: [worker], queues: { [name]: worker.queue }, cards: [], pinned: {}, sent: [] });
  let calls = 0;
  hub.call = async (_machine, route, method) => {
    if (method === 'GET' && route.endsWith('/message-start/v1/capability')) throw Object.assign(new Error('not found'), { status: 404 });
    calls++;
    return { ok: true };
  };
  const finish = transfers.begin(hub, id, name);
  try {
    await sessions.wakeOrdinary(hub, id, name);
    assert.equal(calls, 0);
    assert.equal((await hub.thread(id)).sessions[0].queue[0].submit_id, undefined);
    finish();
    await sessions.wakeOrdinary(hub, id, name);
    assert.equal(calls, 1);
    assert.equal((await hub.thread(id)).sessions[0].queue.length, 0);
  } finally { hub.closed = true; }
});

test('a proven no-effect typing refusal can migrate when its lead ends', async () => {
  const leadInput = require('../app/lead-input.js');
  const entry = { id: 'waiting', submit_id: 'refused', source: 'user', text: 'keep waiting', _lead_input: { id: 'refused', protocol: 'enrolled', state: 'no_effect', typing_refusal: true } };
  const target = { name: 'wc-ended-lead', role: 'lead', live: false, queue: [entry] };
  const thread = { id: 'ended-refusal', machine: 'hub', sessions: [target], queues: { [target.name]: target.queue } };
  const result = await leadInput.reconcileSessionReceipts({}, thread, target);
  assert.equal(result.changed, true);
  assert.equal(result.unresolved, false);
  assert.equal(entry.text, 'keep waiting');
  assert.equal(entry.submit_id, undefined);
  assert.equal(entry._lead_input, undefined);
});

test('after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane', async t => {
  const archive = require('../app/archive-confirmed.js');
  const { dispatch } = require('../app/typing.js');
  const dir = await makeTemp('typing-archive-restart-');
  const first = new Hub({ stateDir: dir, codeVersion: '' }); await first.state.init();
  const id = 'archive-restart', name = 'wc-archive-lead';
  const entry = { id: 'old', submit_id: 'submit-old', text: 'original', source: 'user', at: '2026-01-01T00:00:00Z', _lead_input: { id: 'submit-old', protocol: 'enrolled', state: 'possible_dispatch', session: name, machine: 'hub', session_instance: 'instance', pane_generation: 1 } };
  const otherPane = { ...entry, id: 'other-pane', submit_id: 'submit-other-pane', _lead_input: { ...entry._lead_input, id: 'submit-other-pane', pane_generation: 0 } };
  const target = { name, role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [entry, otherPane] };
  const thread = { id, machine: 'hub', sessions: [target], queues: { [name]: target.queue }, cards: [], pinned: {}, sent: [] };
  await first.save(thread);
  const stale = await first.thread(id);
  let finish, mutationReached;
  const reply = new Promise(resolve => { finish = resolve; });
  const reached = new Promise(resolve => { mutationReached = resolve; });
  first.client.preparePassThrough = async () => () => { mutationReached(); return reply; };
  const key = dispatch(first, name, { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'C-u' }] });
  const hub = new Hub({ stateDir: dir, codeVersion: '' });
  try {
    await Promise.race([reached, key.then(() => assert.fail('manual request returned before the hub restart'))]);
    // A still-running operation can publish a copy read before the typing admission.
    await first.save(stale);
    await first.close();
    await hub.state.init(); hub.archiveAutoSchedule = false;
    const later = { ...entry, id: 'later', submit_id: 'submit-later', text: 'ordinary later', _lead_input: { ...entry._lead_input, id: 'submit-later' } };
    await hub.updateThread(id, current => { current.sessions[0].queue.push(later); });
    const reads = [];
    let transferred = false;
    hub.call = async (machine, route, method, body) => {
      assert.equal(machine, 'hub');
      if (route === '/v1/status') return { archive_confirmed_protocol: 1 };
      if (route === '/v1/archive-confirmed') {
        const { thread_id, operation_id, incarnation, step } = body;
        return { protocol: 1, thread_id, operation_id, incarnation, revision: step === 'stop' ? 1 : 2,
          stopped: true, legacy_drained: true, complete: step === 'preserve',
          pending: [], attention: [], stopped_sessions: [name], kept_files: [], worktrees: [] };
      }
      assert.equal(method, 'GET');
      const submitId = route.split('/').at(-1);
      assert.equal(route, `/v1/lead-input/${name}/receipts/${submitId}`);
      reads.push(submitId);
      if (submitId !== 'submit-old') return { disposition: 'unknown' };
      return { id: submitId, disposition: transferred ? 'accepted' : 'absent', terminal_transferred: transferred, session_instance: 'instance', pane_generation: 1 };
    };
    const started = performance.now();
    await archive.confirm(hub, id, { confirmation_id: 'confirmation-restart', incarnation: archive.incarnationOf(thread) });
    let saved = await hub.thread(id);
    assert.deepEqual(saved._typing_admissions, [{
      thread: id, machine: 'hub', session: name, session_instance: 'instance', pane_generation: 1,
      owner_session: name, entry_id: 'old', submit_id: 'submit-old', protocol: 'enrolled',
    }]);
    assert.deepEqual(saved._archived_queue.map(row => [row.id, row.state, Boolean(row._typing_admission)]),
      [['old', 'uncertain', true], ['other-pane', 'uncertain', false], ['later', 'uncertain', false]]);
    const complete = (submit, delivery) => hub.event({ thread_id: id, session: name, type: 'turn-ended', delivery_id: delivery, submission: { id: submit, state: 'done' } });
    await complete('submit-old', 'late-old');
    await complete('submit-later', 'late-later');
    saved = await hub.thread(id);
    assert.equal(saved._archived_queue[0].text, 'original');
    assert.equal(saved._archived_queue[0].terminal_transferred, undefined);
    const states = saved._archived_queue.map(row => [row.id, row.state]);
    assert.deepEqual(states, [['old', 'uncertain'], ['other-pane', 'uncertain'], ['later', 'delivered']]);
    assert.deepEqual(reads, ['submit-old']);
    t.diagnostic(`restart Archive and callbacks: ${JSON.stringify(states)}, receipt lookups=${JSON.stringify(reads)}, ${(performance.now() - started).toFixed(2)} ms`);
    await archive.advance(hub, id, { force: true });
    saved = await hub.thread(id);
    assert.equal(saved._archive_operation.complete, true);
    assert.equal(saved._archived_queue[0].state, 'uncertain', 'final Archive cleanup cannot treat a missing exact receipt as unsent');
    assert.deepEqual(reads, ['submit-old', 'submit-old', 'submit-other-pane']);
    transferred = true;
    await complete('submit-old', 'late-confirmed-transfer');
    saved = await hub.thread(id);
    assert.equal(saved._archived_queue[0].state, 'uncertain');
    assert.equal(saved._archived_queue[0].terminal_transferred, true);
    assert.equal(saved._archived_queue[0].receipt.session_instance, 'instance');
  } finally { hub.closed = true; finish({ status: 200 }); await key; }
});
