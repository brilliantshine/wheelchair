'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicWrite } = require('./state.js');
const settings = require('./settings.js');
const usage = require('./usage.js');
const { sessionBusy, asideBusy } = require('./auto-update.js');
const { machineNameOf } = require('./balancer.js');
const { physicalProviderFor } = require('./agy-placement.js');
const file = hub => path.join(hub.state.dir, 'harness-updates.json');
async function read(hub) {
  try { const data = JSON.parse(await require('node:fs/promises').readFile(file(hub), 'utf8')); return data && typeof data === 'object' && !Array.isArray(data) ? data : {}; } catch { return {}; }
}
async function describe(hub) {
  const [data, prefs] = await Promise.all([read(hub), settings.load(hub)]);
  return Object.fromEntries(Object.entries(data).map(([key, e]) => [key, { ...e, status: e.last_attempt_at && !e.finished_at ? 'updating' : e.unmanaged ? 'unmanaged' : e.waiting && prefs.agent_updates.enabled ? 'waiting' : e.finished_at && !e.ok ? 'failed' : e.finished_at && e.ok && e.version_before === e.version_after ? 'current' : e.finished_at && e.ok ? 'updated' : null }]));
}
async function request(hub, machine, provider) {
  const key = `${machine}/${provider}`;
  const active = hub._harnessRequests ||= new Map();
  if (active.has(key)) return active.get(key);
  const work = (async () => {
    await hub.state.queued(file(hub), async () => {
      const data = await read(hub), e = data[key] ||= {};
      if (!e.request) {
        e.request = { id: crypto.randomUUID(), at: new Date(hub.state.now()).toISOString() };
        e.waiting = !e.last_attempt_at || Boolean(e.finished_at); e.error = null; e.request_result = false;
        await atomicWrite(file(hub), JSON.stringify(data));
      }
    });
    usage.clearCache(hub);
    await refreshCards(hub);
    await tick(hub, { only: key });
  })().finally(() => active.delete(key));
  active.set(key, work);
  return work;
}

async function refreshCards(hub) {
  const threads = await hub.allThreads();
  for (const snapshot of threads) {
    if (!snapshot.sessions?.some(s => s.live && s.status === 'waiting' && s.waiting_kind === 'start_problem')
        && !(require('./succession.js').gatedPending(snapshot) && snapshot._gated_restart.waiting_problems?.length)) continue;
    await hub.withThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      await require('./start-problems.js').syncCard(hub, thread);
      await hub.save(thread);
    });
  }
}

async function tick(hub, { only = null } = {}) {
  let changed = false, retry = false;
  await hub.state.queued(file(hub), async () => {
    const data = await read(hub), prefs = await settings.load(hub), now = hub.state.now(), stamp = new Date(now).toISOString();
    const statuses = await usage.machineAccounts(hub, { fresh: true });
    const threads = await require('./thread-work.js').snapshotsFor(hub, 'maybe_active');
    const canonical = name => machineNameOf(hub, { machine: name });
    const busy = new Set();
    for (const t of threads) if (!t.archived) {
      for (const s of t.sessions || []) if (sessionBusy(s)) busy.add(`${await canonical(s.machine || t.machine)}/${physicalProviderFor(s.provider)}`);
      for (const a of t.asides || []) if (asideBusy(a)) busy.add(`${await canonical(a.machine || t.machine)}/${physicalProviderFor(a.provider)}`);
    }
    const save = async () => atomicWrite(file(hub), JSON.stringify(data));
    const bump = () => {
      changed = true; hub.bumpSettingsRevision('settings');
      if (!hub._harnessCardRefresh) {
        hub._harnessCardRefresh = true;
        setImmediate(() => refreshCards(hub).catch(error => console.error('Update card refresh failed:', error.name)).finally(() => { hub._harnessCardRefresh = false; }));
      }
    };
    const manual = new Set(Object.entries(data).filter(([, e]) => e.request).map(([key]) => key));
    for (const [key, e] of Object.entries(data)) {
      if (only && key !== only) continue;
      if (!e.last_attempt_at || e.finished_at) continue;
      const slash = key.lastIndexOf('/'), machine = key.slice(0, slash), provider = key.slice(slash + 1);
      let state;
      try { const r = await hub.client.passThrough(machine, `/v1/harnesses/${provider}/install`, 'GET'); if (r.status >= 200 && r.status < 300) state = r.body; } catch { /* Lost jobs are closed by the deadline. */ }
      if (e.request && e.manual_attempt && !e.job_started_at && state) {
        if (state.state === 'running' || (state.started_at && state.started_at !== e.manual_attempt.before)) {
          e.job_started_at = state.started_at;
          await save(); bump();
        } else {
          e.finished_at = stamp; e.ok = false; e.error = 'The update did not start'; e.request_result = true;
          delete e.request; delete e.manual_attempt;
          await save(); bump();
          continue;
        }
      }
      if (e.job_started_at && state?.started_at === e.job_started_at && state.state !== 'running') {
        const versionAfter = statuses[machine]?.harnesses?.[provider]?.version ?? null;
        const cli = require('./providers.js').PROVIDERS[provider]?.cli;
        if (state.state === 'succeeded' && !versionAfter && cli && statuses[machine]?.cliProblems?.[cli] && now - Date.parse(e.last_attempt_at) < 20 * 60000) continue;
        e.finished_at = state.finished_at || stamp; e.ok = state.state === 'succeeded'; e.version_after = versionAfter;
        e.error = e.ok ? null : state.explanation || (Array.isArray(state.output_tail) ? state.output_tail : String(state.output_tail || '').split('\n')).filter(Boolean).at(-1) || null;
      } else if (now - Date.parse(e.last_attempt_at) >= 20 * 60000) { e.finished_at = stamp; e.ok = false; e.error = e.request ? 'Lost track of the update' : 'Lost track of the update; it will be tried again tomorrow'; }
      else continue;
      if (e.request) {
        if (e.ok) {
          retry = true;
          const manifest = require('../../connectors').byProvider(provider);
          const program = manifest && require('../../connectors/common').nativeProgram(manifest, e.version_after);
          if (program?.problem === 'too_old') { e.ok = false; e.error = `${require('./providers').DISPLAY_NAMES[provider]} is still too old`; }
        }
        e.request_result = true; delete e.request; delete e.manual_attempt;
      }
      await save(); bump();
    }
    const seen = new Set();
    for (const [machine, status] of Object.entries(statuses)) for (const [provider, info] of Object.entries(status.harnesses || {})) {
      const key = `${machine}/${provider}`; if (only && key !== only) continue; seen.add(key); const e = data[key] || {};
      const requested = Boolean(e.request);
      if (requested && status.reachable && info.managed === false && (!e.last_attempt_at || e.finished_at)) {
        e.unmanaged = true; e.waiting = false; delete e.request; delete e.manual_attempt;
        data[key] = e; await save(); bump(); continue;
      }
      let eligible = (requested || prefs.agent_updates.enabled) && status.reachable && prefs.harnesses[provider] && info.installed && info.recipe === true && (requested || (!manual.has(key) && (!e.last_attempt_at || (e.finished_at && now - Date.parse(e.last_attempt_at) >= 86400000))));
      if (requested && e.last_attempt_at && !e.finished_at) continue;
      let job;
      if (eligible) { try { const r = await hub.client.passThrough(machine, `/v1/harnesses/${provider}/install`, 'GET'); if (r.status < 200 || r.status >= 300) eligible = false; else job = r.body; } catch { eligible = false; } }
      if (eligible && info.managed !== true) { if (!e.unmanaged || e.request) { e.unmanaged = true; delete e.request; delete e.manual_attempt; data[key] = e; await save(); bump(); } eligible = false; }
      else if (info.managed === true && e.unmanaged) { e.unmanaged = false; data[key] = e; await save(); bump(); }
      if (eligible && job?.state === 'running') {
        if (requested) {
          Object.assign(e, { last_attempt_at: stamp, job_started_at: job.started_at, finished_at: null, ok: null, version_before: info.version, version_after: null, error: null, waiting: false });
          data[key] = e; await save(); bump();
        }
        eligible = false;
      }
      const waiting = Boolean(e.request && !eligible && (!e.last_attempt_at || e.finished_at) || eligible && busy.has(key));
      if (Boolean(e.waiting) !== waiting) { e.waiting = waiting; data[key] = e; await save(); bump(); }
      if (!eligible || waiting) continue;
      Object.assign(e, { last_attempt_at: stamp, job_started_at: null, finished_at: null, ok: null, version_before: info.version, version_after: null, error: null, unmanaged: false, waiting: false }); if (requested) e.manual_attempt = { before: job?.started_at || null }; data[key] = e; await save(); bump();
      try { const r = await hub.client.passThrough(machine, `/v1/harnesses/${provider}/install`, 'POST', {}); if (r.status !== 202) throw Error(r.body?.error || `HTTP ${r.status}`); e.job_started_at = r.body?.started_at || null; }
      catch (error) { if (!requested) { e.finished_at = stamp; e.ok = false; e.error = `Couldn't start the update: ${error.message}`; } bump(); }
      await save();
    }
    for (const [key, e] of Object.entries(data)) if ((!only || key === only) && !seen.has(key) && e.waiting && !e.request) { e.waiting = false; await save(); bump(); }
  });
  if (changed) await refreshCards(hub);
  if (retry) { usage.clearCache(hub); await require('./sessions.js').retryWaiting(hub); }
}
module.exports = { tick, describe, request };
