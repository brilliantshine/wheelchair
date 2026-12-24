'use strict';
const connectors = require('../../connectors');
const { poolForModel, selectionKeyForPool, PHYSICAL_PROVIDER } = connectors.antigravitySelection;

const crypto = require('node:crypto');
const path = require('node:path');
const { appError } = require('./state.js');
const settings = require('./settings.js');
const { PROVIDERS, providerOf } = require('./providers.js');
const agyAdmission = require('./agy-admission.js');

const now = () => new Date().toISOString();
const publicAside = (aside) => {
  const { seed_context, ...rest } = aside;
  if (rest.turn) { const { dispatch, ...turn } = rest.turn; rest.turn = turn; }
  return rest;
};
const brief = (aside) => {
  const { history, ...rest } = publicAside(aside);
  const graphs = [];
  (history || []).forEach((h, entry) => { if (h && h.graph) graphs.push({ entry, path: h.graph }); });
  return { ...rest, graphs };
};
const find = (thread, id) => { const aside = (thread.asides || []).find((a) => a.id === id); if (!aside) throw appError(404, 'aside not found'); return aside; };
function splitSpec(provider) {
  const manifest = connectors.byProvider(provider);
  return manifest?.usage?.splitQuotas ? manifest.usage : null;
}
function isSplit(provider) { return Boolean(splitSpec(provider)); }
function poolFromModel(value) { return poolForModel(value); }
function boundPool(aside) {
  if (aside.quota_pool) return aside.quota_pool;
  if (aside.turn?.quota_pool) return aside.turn.quota_pool;
  if (aside.turn?.state === 'running' && aside.turn?.model) {
    const pool = poolFromModel(aside.turn.model);
    if (pool) return pool;
  }
  for (const h of [...(aside.history || [])].reverse()) {
    const pool = poolFromModel(h?.model);
    if (pool) return pool;
  }
  return null;
}
function entry(aside, provider = aside?.provider) {
  if (!isSplit(provider)) return provider;
  const pool = boundPool(aside);
  return pool ? selectionKeyForPool(pool) : null;
}
async function model(hub, provider, slot, aside = null) {
  if (aside) {
    provider = entry(aside, provider);
    if (!provider) return null;
  }
  try {
    const name = (await settings.modelCommand(hub, [provider, slot])).stdout.trim();
    const effort = (await settings.modelCommand(hub, ['effort', provider, slot])).stdout.trim();
    return { model: name, effort: effort || undefined };
  } catch (error) { if (error.code === 3) return null; throw error; }
}
function close(aside, outcome = 'done') {
  Object.assign(aside, { status: 'closed', pending: [], failed: null, closed_at: now(), outcome });
}
function buildSeedContext(items, messageId, maxChars = 16000) {
  const OMISSION = '[...earlier conversation omitted...]\n\n';
  const anchorIdx = items.findIndex(item => item.type === 'assistant' && item.id === messageId);
  const entries = items.slice(0, anchorIdx + 1).filter(item => (item.type === 'human' || item.type === 'assistant') && typeof item.text === 'string' && item.text.trim()).map(item => `${item.type === 'human' ? 'User' : 'Assistant'}:\n${item.text.trim()}`);
  if (!entries.length) return '';
  const all = entries.join('\n\n');
  if (all.length <= maxChars) return all;
  const budget = Math.max(0, maxChars - OMISSION.length), selected = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    if ([entries[i], ...selected].join('\n\n').length > budget) break;
    selected.unshift(entries[i]);
  }
  return OMISSION + (selected.length ? selected.join('\n\n') : budget > 0 ? entries.at(-1).slice(-budget) : '');
}
function prompt(aside, message) {
  let value;
  if (message.kind === 'start') value = `[wc:aside start ${aside.action} slot=${aside.slot}]\n\n${aside.anchor.quote.split('\n').map((line) => `> ${line}`).join('\n')}\n\n${message.text}`;
  else if (message.kind === 'ask') value = `[wc:aside ask slot=${aside.slot}]\n\n${message.text}`;
  else value = `[wc:aside control slot=${aside.slot}]\n\nWrite the one line for the main thread.`;
  if (message.no_step_up) value += `\n\nAnswer now; stepping up isn't available.`;
  if (!aside.cli_id && aside.seed_context) value = `[Main thread context — partial text excerpt of the main thread (no tool output or files the lead read); this is a separate side conversation, not a reply in the main thread. Read files in the workspace if you need details not shown below.]\n\n${aside.seed_context}\n\n[End of main thread context]\n\n${value}`;
  return value;
}
async function create(hub, thread, input) {
  if (!input || typeof input.message_id !== 'string' || !Number.isInteger(input.start) || !Number.isInteger(input.end) || input.start < 0 || input.start >= input.end || typeof input.quote !== 'string' || !input.quote.trim() || !['ask', 'simpler', 'draw'].includes(input.action)) throw appError(400, 'invalid aside');
  const chat = await require('./chat.js').chat(hub, thread.id);
  if (!chat.items.some((item) => item.type === 'assistant' && item.id === input.message_id)) throw appError(400, 'message not found');
  const lead = require('./lead-recipient.js').currentLiveLead(thread);
  const provider = lead?.provider || providerOf(lead?.cli);
  const manifest = connectors.byProvider(provider);
  if (PROVIDERS[provider]?.asideFork === false) throw appError(400, `Side conversations aren't available on ${PROVIDERS[provider].label} sessions yet`);
  if (manifest?.asideRequiresFullAccess && (await settings.load(hub)).aside_access !== 'full') throw appError(400, `Side conversations on ${PROVIDERS[provider].label} require Full access in Settings`);
  const parent = lead?.[manifest?.asideParentField];
  if (!lead || !parent) throw appError(409, "the lead isn't ready yet");
  const inheritedPool = isSplit(provider) ? (lead.quota_pool || (lead.model ? poolFromModel(lead.model) : null)) : null;
  const selection = { provider, quota_pool: inheritedPool };
  const standard = await model(hub, provider, 'standard', selection), heavy = await model(hub, provider, 'heavy', selection);
  if (!standard && !heavy && (!isSplit(provider) || inheritedPool)) throw appError(409, `asides need a Standard or Heavy model for ${entry(selection, provider) || provider} in Settings`);
  const slot = !standard && !heavy ? (input.action === 'draw' ? 'heavy' : 'standard') : input.action === 'draw' ? (heavy ? 'heavy' : 'standard') : (standard ? 'standard' : 'heavy');
  const aside = { id: crypto.randomUUID(), number: (thread.asides || []).length + 1, anchor: { message_id: input.message_id, start: input.start, end: input.end, quote: input.quote }, action: input.action, created_at: now(), provider, machine: lead.machine || thread.machine, account: lead.account, account_dir: lead.account_dir ?? null, fork_parent: parent, cli_id: null, slot, status: 'open', pending: input.action === 'ask' ? [] : [{ kind: 'start', text: '' }], turn: null, history: [], failed: null, closed_at: null, outcome: null, sent_line: null };
  if (inheritedPool) aside.quota_pool = inheritedPool;
  if (manifest?.asideSeedContext) aside.seed_context = buildSeedContext(chat.items, input.message_id);
  (thread.asides ||= []).push(aside); await hub.save(thread); return aside;
}
async function change(hub, thread, aside, action, input) {
  if (action === 'messages') {
    if (typeof input.text !== 'string' || !input.text.trim()) throw appError(400, 'text is required');
    const started = [...aside.history, ...aside.pending, ...(aside.turn ? [aside.turn.message] : [])].some((m) => m.kind === 'start');
    Object.assign(aside, { status: 'open', closed_at: null, outcome: null, sent_line: null });
    aside.pending.push({ kind: started ? 'ask' : 'start', text: input.text });
  } else if (action === 'close') {
    if (!['done', 'changed'].includes(input.outcome)) throw appError(400, 'invalid outcome');
    if (input.outcome === 'changed') {
      if (typeof input.line !== 'string' || !input.line.trim()) throw appError(400, 'line is required');
      const lead = require('./lead-recipient.js').currentLiveLead(thread);
      if (!lead) throw appError(409, 'no live lead');
      const quote = aside.anchor.quote.length > 80 ? `${aside.anchor.quote.slice(0, 80)}…` : aside.anchor.quote;
      await hub.enqueue(thread, lead.name, `${input.line}\n\n(from aside ${aside.number} on: "${quote}")`, 'user');
      aside.sent_line = input.line;
    }
    close(aside, input.outcome);
  } else if (action === 'retry') {
    if (!aside.failed) throw appError(409, 'nothing to retry');
    const split = splitSpec(aside.provider);
    if (split) {
      const known = boundPool(aside);
      if (known) { aside.quota_pool = known; delete aside.needs_pool_choice; }
      else if (aside.cli_id || (aside.history || []).length) aside.needs_pool_choice = true;
    }
    if (aside.needs_pool_choice) {
      if (!split?.pools?.includes(input.quota_pool)) throw appError(400, 'choose an Antigravity model group');
      aside.quota_pool = input.quota_pool; delete aside.needs_pool_choice;
    } else if (input.quota_pool !== undefined) throw appError(409, 'the model group is already bound');
    aside.failed = null;
  } else if (action === 'think-harder') {
    const last = [...aside.history].reverse().find((m) => ['start', 'ask'].includes(m.kind));
    if (aside.status !== 'open' || aside.slot !== 'standard' || aside.turn || aside.failed || !last || !await model(hub, aside.provider, 'heavy', aside)) throw appError(409, 'cannot think harder');
    aside.slot = 'heavy'; aside.pending.push({ kind: last.kind, text: last.text });
  } else if (action === 'summary') {
    if (aside.status !== 'open' || !aside.cli_id || aside.turn || aside.failed) throw appError(409, 'cannot summarize yet');
    aside.pending.push({ kind: 'control', text: '' });
  } else throw appError(404, 'route not found');
  await hub.save(thread);
}
async function graph(hub, thread, aside, reply) {
  const match = /```wc-graph[ \t]*\r?\n([\s\S]*?)```/.exec(reply);
  if (!match) return { reply, graph: null, graph_error: null };
  const text = (reply.slice(0, match.index) + reply.slice(match.index + match[0].length)).trim();
  try {
    const repo = path.resolve(thread.project);
    const key = `${path.basename(repo)}-${crypto.createHash('sha256').update(repo).digest('hex').slice(0, 8)}`;
    const graphPath = path.join(hub.graphCacheRoot, key, 'asides', `${aside.id}-${aside.history.length}.json`);
    await hub.saveGraph(graphPath, JSON.parse(match[1]));
    return { reply: text, graph: graphPath, graph_error: null };
  } catch (error) { return { reply: text, graph: null, graph_error: `Couldn't draw that: ${error.message}` }; }
}
async function readThreadLocked(hub, id, { snapshot = false } = {}) {
  const probe = hub.threadWork?.beginProbe?.(id);
  try {
    return await (snapshot ? require('./archive-confirmed.js').freshThread(hub, id) : hub.thread(id));
  } catch (error) {
    if (error?.status === 404) {
      if (probe) hub.threadWork.removeIfUntouched(id, probe);
      else hub.threadWork?.remove(id);
      error._threadMissing = true;
    }
    throw error;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
}
async function claim(hub, id) {
  return hub.withThread(id, async () => {
    const thread = await readThreadLocked(hub, id), items = [];
    if (thread.archived) return items;
    for (const aside of thread.asides || []) {
      if (!aside.turn && aside.status === 'open' && aside.pending.length && !aside.failed) {
        if (connectors.byProvider(aside.provider)?.asideRequiresFullAccess && (await settings.load(hub)).aside_access !== 'full') {
          aside.failed = `Side conversations on ${PROVIDERS[aside.provider].label} require Full access in Settings`; await hub.save(thread); continue;
        }
        let resolved;
        if (isSplit(aside.provider)) {
          let known = boundPool(aside);
          const lead = !known && !aside.cli_id && !(aside.history || []).length && !aside.needs_pool_choice
            ? require('./lead-recipient.js').currentLiveLead(thread)
            : null;
          if (lead) {
            known = lead.quota_pool || (lead.model ? poolFromModel(lead.model) : null);
            if (!aside.machine && lead.machine) aside.machine = lead.machine;
          }
          if (known) aside.quota_pool = known;
          if (!aside.quota_pool) { aside.needs_pool_choice = true; aside.failed = 'Choose an Antigravity model group to retry'; await hub.save(thread); continue; }
          resolved = await agyAdmission.resolveAntigravityAdmission(hub, { machine: aside.machine || thread.machine, ...(aside.account ? { account: aside.account } : {}), quota_pool: aside.quota_pool, slot: aside.slot });
          if (!resolved.ok) { aside.failed = resolved.reason || 'Antigravity model is unavailable'; await hub.save(thread); continue; }
        } else resolved = await model(hub, aside.provider, aside.slot);
        if (!resolved) { aside.failed = 'the model is off in Settings'; await hub.save(thread); continue; }
        aside.turn = {
          id: crypto.randomUUID(),
          state: 'dispatching',
          message: aside.pending.shift(),
          at: now(),
          model: resolved.model,
          effort: resolved.effort || null,
          ...(isSplit(aside.provider) ? { quota_pool: aside.quota_pool, sign_in_generation: resolved.sign_in_generation || null, account: aside.account, machine: aside.machine || thread.machine } : {}),
        };
        await hub.save(thread);
      }
      if (!aside.turn) continue;
      const turn = aside.turn;
      let body;
      if (turn.state === 'dispatching') {
        if (!turn.model && !isSplit(aside.provider)) {
          const resolved = await model(hub, aside.provider, aside.slot);
          if (!resolved) { aside.failed = 'the model is off in Settings'; aside.pending.unshift(turn.message); aside.turn = null; await hub.save(thread); continue; }
          Object.assign(turn, { model: resolved.model, effort: resolved.effort || null }); await hub.save(thread);
        }
        const saved = await settings.load(hub);
        const style = settings.renderStyle(saved.style);
        // `thread_id` scopes the start to its owner so an Archive of that thread can stop it. A body saved
        // before this field existed is sent exactly as saved: the machine fingerprints the whole body, and
        // a changed copy of an admitted turn would be an identity conflict.
        body = turn.dispatch || {
          turn_id: turn.id,
          thread_id: thread.id,
          provider: aside.provider,
          account_dir: Object.hasOwn(aside, 'account_dir') ? aside.account_dir : (aside.account === `default-${aside.provider}` ? null : `~/.wheelchair/accounts/${aside.account}`),
          cwd: thread.worktree,
          model: turn.model,
          ...(turn.effort ? { effort: turn.effort } : {}),
          ...(turn.quota_pool ? { quota_pool: turn.quota_pool, ...(turn.sign_in_generation ? { sign_in_generation: turn.sign_in_generation } : {}) } : {}),
          mode: aside.cli_id ? 'resume' : 'fork',
          from: aside.cli_id || aside.fork_parent,
          new_id: turn.id,
          prompt: prompt(aside, turn.message),
          access: saved.aside_access === 'full' ? 'full' : 'read-only',
          ...(style ? { style } : {}),
        };
        if (turn.quota_pool && !turn.dispatch) { turn.dispatch = body; await hub.save(thread); }
      }
      items.push({ asideId: aside.id, turnId: turn.id, state: turn.state, provider: aside.provider, account: turn.account || aside.account, machine: turn.machine || aside.machine || thread.machine, body, retire: isSplit(aside.provider) && turn.state === 'dispatching' && !turn.quota_pool, hasTurnModel: Boolean(turn.model), hasTurnPool: Boolean(turn.quota_pool), needsIdentity: isSplit(aside.provider) && (!turn.model || !turn.quota_pool) });
    }
    return items;
  });
}
async function call(hub, id, item) {
  const base = `/v1/aside-turns/${encodeURIComponent(item.turnId)}`;
  const retireIfUnadmitted = async () => {
    const archive = require('./archive-confirmed.js');
    const thread = await archive.freshThread(hub, id);
    return archive.dispatchCleanup(hub, thread, { kind: 'aside-retire', target: item.turnId },
      `${base}/retire-if-unadmitted?cleanup_thread_id=${encodeURIComponent(id)}`, {
        machine: item.machine, method: 'POST', body: {},
        needed: fresh => !fresh.archived && fresh.asides.some(aside => aside.turn?.id === item.turnId),
        proved: (value, error) => !error && ['retired', 'admitted'].includes(value?.state),
      });
  };
  const retire = async (reason) => {
    try {
      const receipt = await retireIfUnadmitted();
      if (receipt.state === 'retired') return { ...receipt, reason };
      if (receipt.state === 'admitted' && receipt.result) return { ...receipt.result, admission_identity: receipt.identity };
    } catch { /* Keep reconciling the original ID until a durable receipt arrives. */ }
    return null;
  };
  try {
    const result = await hub.call(item.machine, base, 'GET');
    if (result && result.state !== 'running' && item.needsIdentity) {
      try {
        const receipt = await retireIfUnadmitted();
        if (receipt?.state === 'admitted') return { ...result, admission_identity: receipt.identity ?? null };
      } catch (receiptError) {
        if (!item.hasTurnModel && !item.hasTurnPool && receiptError?.status !== 404 && receiptError?.status !== 400) return null;
      }
    }
    return result;
  }
  catch (error) {
    if (error.status !== 404) return null;
    if (item.state === 'running') return isSplit(item.provider) ? null : { state: 'failed', error: 'the machine lost this turn' };
    const held = await hub.withThread(id, async () => {
      const thread = await readThreadLocked(hub, id);
      const aside = (thread.asides || []).find((a) => a.id === item.asideId);
      return !thread.archived && aside?.turn?.id === item.turnId && aside.turn.state === 'dispatching';
    });
    if (!held) return null;
    if (connectors.byProvider(item.body.provider)?.asideRequiresFullAccess) {
      const saved = await settings.load(hub);
      if (saved.aside_access !== 'full') {
        const reason = `Side conversations on ${PROVIDERS[item.body.provider].label} require Full access in Settings`;
        if (!isSplit(item.provider)) return { state: 'failed', error: reason, limit: false };
        item.retire = true; item.retireReason = reason;
      } else item.body.access = 'full';
    }
    if (!item.retire && item.body?.quota_pool) {
      let status;
      try { status = await hub.call(item.machine, '/v1/status', 'GET'); } catch { return null; }
      if (await require('./ready.js').outOfDate(hub, status)) {
        item.retire = true; item.retireReason = 'The machine service is out of date';
      } else if (item.body.quota_pool !== connectors.byProvider(item.provider)?.provider) {
        if (status.split_quotas !== 1 || !status.sign_in_generation) {
          item.retire = true; item.retireReason = `${item.machine} needs an Antigravity split quota upgrade or sign-in`;
        } else if (status.sign_in_generation !== item.body.sign_in_generation) {
          item.retire = true;
        }
      }
    }
    if (item.retire) return retire(item.retireReason);
    if (item.body?.quota_pool) {
      if (!item.body.model) return retire('Antigravity model is unresolved');
      const admission = await agyAdmission.resolveAntigravityAdmission(hub, {
        machine: item.machine, account: item.account, quota_pool: item.body.quota_pool,
        model: item.body.model, effort: item.body.effort, requireModelAvailable: true,
      });
      if (admission.model_missing) return retire(admission.reason);
      if (!admission.ok) return { state: 'waiting', reason: admission.reason };
      if (item.body.quota_pool !== PHYSICAL_PROVIDER && admission.sign_in_generation !== item.body.sign_in_generation) {
        return retire();
      }
    }
    if (await require('./archive-confirmed.js').closedNow(hub, id)) return retire('Thread archived');
    try { await hub.call(item.machine, '/v1/aside-turns', 'POST', item.body, 60000); return { state: 'running' }; }
    catch (postError) {
      if (isSplit(item.provider) && postError?.status === 409) return retire(postError.message || 'Antigravity model is unavailable');
      return null;
    }
  }
}
async function applyResult(hub, thread, aside, result) {
  const turn = aside.turn;
  const split = isSplit(aside.provider);
  const identity = result.admission_identity;
  if (identity && typeof identity === 'object' && split) {
    const priorPool = aside.quota_pool || (() => {
      for (const h of [...(aside.history || [])].reverse()) {
        const pool = poolFromModel(h?.model);
        if (pool) return pool;
      }
      return null;
    })();
    const idModel = typeof identity.model === 'string' && identity.model ? identity.model : null;
    const idPool = selectionKeyForPool(identity.quota_pool) ? identity.quota_pool : null;
    const idGen = typeof identity.sign_in_generation === 'string' && identity.sign_in_generation ? identity.sign_in_generation : null;
    const idAccount = typeof identity.account === 'string' && identity.account ? identity.account : null;
    const account = turn.account || aside.account;
    const actualPool = idModel ? poolFromModel(idModel) : null;
    const turnActualPool = turn.model ? poolFromModel(turn.model) : null;
    const resolvedPool = idPool || actualPool;
    if (identity.turn_id && identity.turn_id !== turn.id) turn.bound_conflict = true;
    if (identity.provider && identity.provider !== aside.provider) turn.bound_conflict = true;
    if (identity.quota_pool != null && !idPool) turn.bound_conflict = true;
    if (idModel && turn.model && idModel !== turn.model) turn.bound_conflict = true;
    if (idPool && turn.quota_pool && idPool !== turn.quota_pool) turn.bound_conflict = true;
    if (idGen && turn.sign_in_generation && idGen !== turn.sign_in_generation) turn.bound_conflict = true;
    if (idAccount && account && idAccount !== account) turn.bound_conflict = true;
    if (actualPool && idPool && actualPool !== idPool) turn.bound_conflict = true;
    if (actualPool && turn.quota_pool && actualPool !== turn.quota_pool) turn.bound_conflict = true;
    if (idPool && turnActualPool && idPool !== turnActualPool) turn.bound_conflict = true;
    if (priorPool && resolvedPool && priorPool !== resolvedPool) turn.bound_conflict = true;
    if (!turn.bound_conflict) {
      if (idModel && !turn.model) turn.model = idModel;
      if (idGen && !turn.sign_in_generation) turn.sign_in_generation = idGen;
      if (idAccount && !turn.account) turn.account = idAccount;
      const provedPool = turn.quota_pool || resolvedPool;
      if (provedPool && !turn.quota_pool) turn.quota_pool = provedPool;
      if (provedPool && !aside.quota_pool) {
        aside.quota_pool = provedPool;
        delete aside.needs_pool_choice;
      }
    }
  }
  const historyModel = turn.bound_conflict ? null : (turn.model || null);
  const message = turn.message;
  if (result.state === 'ok') {
    if (!aside.cli_id) aside.cli_id = result.conversation_id;
    if (split && !turn.bound_conflict && !aside.quota_pool) {
      const inferred = turn.quota_pool || (turn.model ? poolFromModel(turn.model) : null);
      if (inferred) aside.quota_pool = inferred;
    }
    let reply = String(result.reply || '');
    const marker = /^\s*\[wc:step-up\]\s*([^\n]*)\s*$/.exec(reply);
    if (message.kind !== 'control' && marker) {
      if (message.no_step_up) { result = { state: 'failed', error: "The aside couldn't answer" }; }
      else {
        const heavy = await model(hub, aside.provider, 'heavy', aside);
        if (aside.status === 'open' && aside.slot === 'standard' && heavy) { aside.history.push({ kind: 'note', text: `Thinking harder: ${marker[1]}`, at: now() }); aside.slot = 'heavy'; aside.pending.unshift(message); }
        else { if (!heavy) aside.history.push({ kind: 'note', text: "Can't think harder: the stronger model is off in Settings", at: now() }); if (aside.status === 'open') aside.pending.unshift({ ...message, no_step_up: true }); else aside.history.push({ kind: message.kind, text: message.text, reply, model: historyModel, at: now(), graph: null, graph_error: null }); }
      }
    } else {
      if (message.kind === 'control') reply = reply.replace(/^\s*\[wc:step-up\]\s*/, '');
      const drawn = await graph(hub, thread, aside, reply);
      aside.history.push({ kind: message.kind, text: message.text, ...drawn, model: historyModel, at: now() });
    }
  }
  if (result.state === 'failed') {
    let conflict = Boolean(turn.bound_conflict);
    if (split) {
      const bound = turn.model ? poolFromModel(turn.model) : null;
      const pool = turn.quota_pool || bound;
      const actual = result.model ? poolFromModel(result.model) : null;
      if (pool && bound && bound !== pool) conflict = true;
      if (pool && actual && actual !== pool) conflict = true;
      if (!conflict && !aside.quota_pool && pool) aside.quota_pool = pool;
      if (result.limit) {
        (hub.usageRefresh ||= new Set()).add(turn.account || aside.account);
        hub.usageAttempts?.delete(turn.account || aside.account);
        if (typeof hub.pollIdle === 'function') setImmediate(() => hub.pollIdle().catch(() => {}));
        const canHold = !conflict && pool && (pool === PHYSICAL_PROVIDER || Boolean(turn.sign_in_generation));
        if (canHold) {
          if (!turn.limit_at) { turn.limit_at = now(); await hub.save(thread); }
          const reset = result.limited_until || result.resets_at || null;
          await require('./usage.js').recordPoolLimit(hub, {
            account: turn.account || aside.account,
            machine: turn.machine || aside.machine || thread.machine,
            quota_pool: pool,
            ...(turn.model ? { model: turn.model } : {}),
            ...(result.model ? { actual_model: result.model } : {}),
            sign_in_generation: turn.sign_in_generation || null,
            at: turn.limit_at,
            ...(reset ? { limited_until: reset } : {}),
          });
        }
      }
    }
    const notice = result.limit
      ? (conflict ? 'Hit the usage limit; model identity conflicts, so quota was not attributed' : 'Hit the usage limit')
      : (result.error || 'The aside failed');
    if (aside.status === 'closed') { aside.history.push({ kind: 'note', text: notice, at: now() }, { kind: message.kind, text: message.text, reply: null, model: historyModel, at: now(), graph: null, graph_error: null }); }
    else { aside.pending.unshift(message); aside.failed = notice; }
  }
  aside.turn = null; await hub.save(thread);
}
async function pass(hub, id) {
  const items = await claim(hub, id);
  for (const item of items) item.result = await call(hub, id, item);
  const { acks, cancels, again } = await hub.withThread(id, async () => {
    const thread = await readThreadLocked(hub, id), acks = [], cancels = [];
    let changed = false;
    for (const item of items) {
      const aside = (thread.asides || []).find((a) => a.id === item.asideId);
      if (!item.result) continue;
      if (thread.archived || !aside?.turn || aside.turn.id !== item.turnId) {
        if (item.result.state === 'running') cancels.push({ machine: item.machine, turnId: item.turnId });
        continue;
      }
      if (item.result.state === 'retired') {
        const known = isSplit(aside.provider) ? boundPool(aside) : null;
        aside.pending.unshift(aside.turn.message); aside.turn = null;
        if (!isSplit(aside.provider)) {
          aside.failed = item.result.reason || 'The aside failed';
        } else if (known) {
          aside.quota_pool = known;
          aside.failed = item.result.reason || null;
        } else {
          aside.needs_pool_choice = true;
          aside.failed = item.result.reason ? `${item.result.reason}. Choose an Antigravity model group to retry` : 'Choose an Antigravity model group to retry';
        }
        await hub.save(thread); changed = true;
      } else if (item.result.state === 'waiting') {
        const reason = item.result.reason || 'Waiting for Antigravity quota';
        if (aside.turn.waiting_reason !== reason) { aside.turn.waiting_reason = reason; await hub.save(thread); }
      } else if (item.result.state === 'running') {
        if (aside.turn.state === 'dispatching') { aside.turn.state = 'running'; delete aside.turn.waiting_reason; await hub.save(thread); }
      } else {
        await applyResult(hub, thread, aside, item.result);
        acks.push({ machine: item.machine, turnId: item.turnId }); changed = true;
      }
    }
    return { acks, cancels, again: changed && !thread.archived && (thread.asides || []).some((a) => a.status === 'open' && a.pending.length && !a.failed && !a.turn) };
  });
  for (const cancel of cancels) {
    const archive = require('./archive-confirmed.js');
    const thread = await archive.freshThread(hub, id);
    if (archive.closed(thread)) break;
    await cancelTurn(hub, thread, cancel.turnId, cancel.machine, { recorded: false }).catch(() => {});
  }
  for (const ack of acks) {
    const archive = require('./archive-confirmed.js');
    const thread = await archive.freshThread(hub, id);
    if (archive.closed(thread)) break;
    await archive.dispatchCleanup(hub, thread, { kind: 'aside-ack', target: ack.turnId },
      `/v1/aside-turns/${encodeURIComponent(ack.turnId)}/ack?cleanup_thread_id=${encodeURIComponent(id)}`, {
        machine: ack.machine, method: 'POST', proved: (value, error) => !error && value?.ok === true,
      }).catch(() => {});
  }
  return again;
}
const pumpStates = new WeakMap();
function pump(hub, id, { fromTimer = false } = {}) {
  if (!pumpStates.has(hub)) pumpStates.set(hub, new Map());
  const pumps = pumpStates.get(hub);
  const existing = pumps.get(id);
  if (existing) { if (!fromTimer) existing.again = true; return fromTimer ? Promise.resolve() : existing.promise; }
  const entry = { again: false };
  entry.promise = (async () => {
    do {
      entry.again = false;
      try {
        while (await pass(hub, id)) { /* drain newly runnable messages */ }
      } catch (error) {
        if (error?._threadMissing && fromTimer) break;
        throw error;
      }
    } while (entry.again);
  })().finally(() => { if (pumps.get(id) === entry) pumps.delete(id); });
  pumps.set(id, entry);
  return entry.promise;
}
function needsPump(thread) { return Boolean(thread && !thread.archived && (thread.asides || []).some((aside) => aside.turn || (aside.status === 'open' && aside.pending?.length && aside.failed == null))); }
function needsCancel(thread) { return Boolean(thread?.pending_cancels?.length && !require('./archive-confirmed.js').closed(thread)); }

function cancelTurn(hub, thread, target, machine, { recorded = true } = {}) {
  const route = `/v1/aside-turns/${encodeURIComponent(target)}?cleanup_thread_id=${encodeURIComponent(thread.id)}`;
  return require('./archive-confirmed.js').dispatchCleanup(hub, thread, { kind: 'aside', target }, route, {
    machine,
    needed: fresh => recorded ? fresh.pending_cancels?.includes(target) : !fresh.asides.some(aside => aside.turn?.id === target),
    proved: (value, error) => value?.ok === true || error?.status === 404,
    apply: () => hub.updateThread(thread.id, fresh => {
      fresh.pending_cancels = (fresh.pending_cancels || []).filter(turn => turn !== target);
    }),
  });
}
const cancelStates = new WeakMap();
async function sweepCancels(hub, id) {
  if (!cancelStates.has(hub)) cancelStates.set(hub, new Set());
  const cancelSweeps = cancelStates.get(hub);
  if (cancelSweeps.has(id)) return;
  cancelSweeps.add(id);
  try {
    const archive = require('./archive-confirmed.js');
    const thread = await readThreadLocked(hub, id, { snapshot: true }).catch(error => {
      if (error.status !== 404 && !error._threadMissing) throw error;
    });
    if (!needsCancel(thread)) return;
    for (const target of thread.pending_cancels) {
      if (await archive.closedNow(hub, id)) break;
      await cancelTurn(hub, thread, target, thread.machine).catch(() => {});
    }
  } finally { cancelSweeps.delete(id); }
}
module.exports = { buildSeedContext, publicAside, brief, change, close, create, find, model, needsCancel, needsPump, pump, sweepCancels };
