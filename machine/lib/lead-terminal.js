'use strict';

const crypto = require('node:crypto');
const connectors = require('../../connectors');
const ownPaste = require('./own-paste');

const PRIVATE_TERMINAL_FIELDS = ['lead_terminal'];

const SUBMISSION_KEYS = new Set(['Enter', 'C-m', 'KP_Enter']);
const INTERRUPT_KEYS = new Set(['Escape', 'C-c']);
const RECALL_KEYS = new Set(['Up', 'C-p']);

// Explicit small allowlist of read-only navigation keys safe on an owned draft.
// Everything else fails closed when an operation owns a draft.
const SAFE_NAVIGATION_KEYS = new Set([
  'Left', 'Right', 'Up', 'Down',
  'Home', 'End',
  'PageUp', 'PageDown', 'PPage', 'NPage',
  'BLeft', 'BRight',
]);

const AFFIRMATIVE_ACTION_RE = /\b(allow|yes|approve|confirm|accept|continue|proceed|run|ok)\b/;
const DENY_ACTION_RE = /\b(deny|no|reject|decline|don't allow|refuse)\b/;
// The Codex model picker is shown only in the terminal snapshot: it is never relayed as a permission card.
const MODEL_PICKER_SCOPE = 'model_picker';
const CANCEL_ACTION_RE = /\b(cancel|dismiss|abort|escape|close)\b/;
const AMEND_ACTION_RE = /\b(amend|edit|modify|explain)\b/;

function promptContentDigest(p) {
  return p.content_digest || (p.content_text ? sha256(p.content_text) : sha256(`${p.scope || 'permission_prompt'}:${p.action || ''}:${p.request_id || ''}`));
}

function isModelPickerEvidence(evidence) {
  return evidence?.overlay === MODEL_PICKER_SCOPE || evidence?.prompt?.scope === MODEL_PICKER_SCOPE;
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function isSubmissionKey(keys, cli, adapter = null) {
  if (SUBMISSION_KEYS.has(keys)) return true;
  if (keys === 'Tab' && (typeof adapter?.managedTurnClassifyKey === 'function' || connectors.manifest(cli)?.capabilities?.sandbox)) return true;
  return false;
}

function isSafeNavigationKey(keys) {
  return typeof keys === 'string' && SAFE_NAVIGATION_KEYS.has(keys);
}

/**
 * Provider- and action-aware key validation for permission prompts.
 * `allowed_actions` alone is a list of selectable labels, not a key mapping.
 */
function isKeyPermittedForPromptAction(session, adapter, prompt, keys) {
  if (!prompt || typeof keys !== 'string' || !keys) return false;

  if (typeof adapter?.isPermissionKeyAllowed === 'function') {
    const custom = adapter.isPermissionKeyAllowed(session, prompt, keys);
    if (typeof custom === 'boolean') return custom;
  }

  const action = prompt.action;
  if (typeof action !== 'string' || !action.trim()) return false;

  if (Array.isArray(prompt.allowed_actions) && prompt.allowed_actions.length > 0) {
    if (!prompt.allowed_actions.includes(action)) return false;
  }

  // Explicit per-action key map from connector evidence takes precedence.
  if (prompt.action_keys && typeof prompt.action_keys === 'object') {
    if (Array.isArray(prompt.action_keys)) {
      return prompt.action_keys.includes(keys);
    }
    const mapped = prompt.action_keys[action];
    if (Array.isArray(mapped)) {
      return mapped.includes(keys);
    }
    return false;
  }

  const norm = action.trim().toLowerCase();
  if (CANCEL_ACTION_RE.test(norm)) {
    return keys === 'Escape' || SUBMISSION_KEYS.has(keys);
  }
  if (DENY_ACTION_RE.test(norm)) {
    return keys === 'n' || keys === 'Escape' || SUBMISSION_KEYS.has(keys);
  }
  if (AMEND_ACTION_RE.test(norm)) {
    return keys === 'Tab' || SUBMISSION_KEYS.has(keys);
  }
  if (AFFIRMATIVE_ACTION_RE.test(norm)) {
    return SUBMISSION_KEYS.has(keys) || keys === 'Space' || keys === 'y';
  }

  // Fail closed on unrecognized action labels.
  return false;
}

function ensureLeadTerminal(session) {
  session.lead_terminal ||= {
    enrolled: Boolean(session.terminal_enrolled),
    enrollment_id: session.enrollment_id || null,
    prompt_epoch: 0,
    active_prompt: null,
    pending_events: [],
    retired_prompt_ids: [],
    active_interrupt: null,
    recall_guard: null,
    owned_draft: null,
    last_refusal: null,
    pending_observation: false,
  };
  const lt = session.lead_terminal;
  lt.pending_events ||= [];
  lt.retired_prompt_ids ||= [];
  if (!lt.enrollment_id && session.enrollment_id) lt.enrollment_id = session.enrollment_id;
  if (!Number.isInteger(lt.prompt_epoch) || lt.prompt_epoch < 0) lt.prompt_epoch = 0;
  return lt;
}

function isSessionEnrolled(session, customCheck) {
  if (typeof customCheck === 'function') return Boolean(customCheck(session));
  return Boolean(session?.lead_input?.enrolled || session?.lead_terminal?.enrolled || session?.terminal_enrolled);
}

function retirePromptId(lt, promptId) {
  if (!promptId) return;
  if (!lt.retired_prompt_ids.includes(promptId)) {
    lt.retired_prompt_ids.push(promptId);
    while (lt.retired_prompt_ids.length > 64) lt.retired_prompt_ids.shift();
  }
}

function getOwnedDraftInfo(session, lt) {
  const receipts = session?.lead_input?.receipts;
  if (receipts && typeof receipts === 'object') {
    for (const r of Object.values(receipts)) {
      if (!r) continue;
      if (r.disposition === 'buffered' || (r.disposition === 'pending' && (r.paste_possible || r.paste_succeeded || r.enter_attempted))) {
        const ltMatch = lt?.owned_draft?.receipt_id === r.id ? lt.owned_draft : null;
        return {
          receipt_id: r.id,
          pane_generation: r.pane_generation || session.pane_generation || 1,
          possible_enter: Boolean(r.enter_attempted || ltMatch?.possible_enter),
          draft_digest: ltMatch?.draft_digest || (typeof r.text === 'string' ? sha256(r.text) : null),
          draft_text: typeof r.text === 'string' ? r.text : (ltMatch?.draft_text ?? null),
          paste_record: r.paste_record || ltMatch?.paste_record || null,
        };
      }
    }
    if (lt?.owned_draft?.receipt_id && Object.hasOwn(receipts, lt.owned_draft.receipt_id)) {
      const rec = receipts[lt.owned_draft.receipt_id];
      if (rec && ['accepted', 'queued', 'unsent', 'no_effect'].includes(rec.disposition)) {
        return null;
      }
    }
  }
  if (lt?.owned_draft?.receipt_id) return lt.owned_draft;
  if (session?.owned_draft?.receipt_id) return session.owned_draft;
  if (session?.pending_paste?.receipt_id) return session.pending_paste;
  return null;
}

function isClaudeRecallProtected(session, lt) {
  const receipts = session?.lead_input?.receipts;
  if (receipts && typeof receipts === 'object') {
    for (const r of Object.values(receipts)) {
      if (!r) continue;
      if (r.disposition === 'queued' || (r.disposition === 'pending' && r.enter_attempted && r.intent === 'send_now')) {
        return true;
      }
    }
    if (lt?.recall_guard?.receipt_id && Object.hasOwn(receipts, lt.recall_guard.receipt_id)) {
      const rec = receipts[lt.recall_guard.receipt_id];
      if (rec && ['accepted', 'unsent', 'no_effect'].includes(rec.disposition)) {
        return false;
      }
    }
  }
  return Boolean(lt?.recall_guard?.protected);
}

function hasOwnedDraft(session, lt) {
  return Boolean(getOwnedDraftInfo(session, lt));
}

function isRunExplicitlyEndedOrUnknown(run) {
  if (!run || typeof run !== 'object') return false;
  if (run.active === false || run.idle === true) return true;
  if (run.status === 'ended' || run.status === 'idle' || run.status === 'unknown') return true;
  return false;
}

function getActiveTurnId(session, evidence) {
  const run = evidence?.run;
  if (run) {
    if (isRunExplicitlyEndedOrUnknown(run)) return null;
    if (run.receipt_turn_id || run.turn_id) {
      return run.receipt_turn_id || run.turn_id;
    }
    // If connector explicitly reports no turn_id on an authoritative run object,
    // do not fall back to stale session fields.
    if ('receipt_turn_id' in run || 'turn_id' in run) return null;
  }
  return session?.receipt_turn_id
    || session?.lead_input?.active_turn_id
    || session?.managed_turn?.scan?.matched_turn_id
    || session?.managed_turn?.scan?.active_turn_id
    || session?.managed_turn?.generation
    || session?.active_turn_id
    || null;
}

function getPendingInputId(session, evidence) {
  const run = evidence?.run;
  if (run && 'pending_input_id' in run) {
    return run.pending_input_id || null;
  }
  const receipts = session?.lead_input?.receipts;
  if (receipts && typeof receipts === 'object') {
    for (const r of Object.values(receipts)) {
      if (r && (r.disposition === 'pending' || r.disposition === 'buffered' || r.disposition === 'queued')) {
        return r.id;
      }
    }
  }
  return session?.pending_input_id
    || session?.active_submit_id
    || session?.lead_terminal?.owned_draft?.receipt_id
    || null;
}

/**
 * Build public-safe pane metadata for a session.
 * Never includes raw prompt text, draft text, or private digests.
 */
function getPublicMetadata(session) {
  if (!session) return { permission_prompt: null, interrupt: null, owned_draft: null };
  const lt = session.lead_terminal;
  const paneGen = session.pane_generation || 1;

  let permission_prompt = null;
  if (lt?.active_prompt && lt.active_prompt.pane_generation === paneGen
    && (lt.active_prompt.scope !== MODEL_PICKER_SCOPE || lt.active_prompt.focus_confirmed)) {
    permission_prompt = {
      id: lt.active_prompt.id,
      action: lt.active_prompt.action ?? null,
      action_visible: Boolean(lt.active_prompt.action_visible),
      ...(Number.isInteger(lt.active_prompt.action_row) ? { action_row: lt.active_prompt.action_row } : {}),
      pane_generation: lt.active_prompt.pane_generation,
      ...(lt.active_prompt.scope === MODEL_PICKER_SCOPE ? { scope: MODEL_PICKER_SCOPE, label: 'Back', epoch: lt.active_prompt.epoch } : {}),
    };
  }

  let interrupt = null;
  const turnId = getActiveTurnId(session, null);
  const pendingInputId = getPendingInputId(session, null);
  if (turnId || pendingInputId) {
    interrupt = {
      pane_generation: paneGen,
      ...(turnId ? { turn_id: turnId } : {}),
      ...(pendingInputId ? { pending_input_id: pendingInputId } : {}),
    };
  }

  const owned = getOwnedDraftInfo(session, lt);
  const owned_draft = owned ? {
    receipt_id: owned.receipt_id,
    pane_generation: owned.pane_generation || paneGen,
    possible_enter: Boolean(owned.possible_enter),
  } : null;

  return { permission_prompt, interrupt, owned_draft };
}

/**
 * Default connector evidence observer.
 * Prefers `adapter.observeTerminalState` / `adapter.promptEvidence` when available,
 * and falls back safely to existing `promptText` / `readyText` / `managedTurnClassifyKey`.
 */
function defaultObservePane(session, pane, adapter) {
  if (typeof pane !== 'string') return { focus: 'unknown', prompt: null, composer: null, run: null };
  if (typeof adapter?.observeTerminalState === 'function') {
    return adapter.observeTerminalState(session, pane);
  }
  if (typeof adapter?.promptEvidence === 'function') {
    const pe = adapter.promptEvidence(session, pane);
    if (pe) {
      if (pe.prompt !== undefined || pe.focus !== undefined) return pe;
      return {
        focus: pe.recognized ? 'prompt' : 'unknown',
        prompt: pe,
        composer: pe.composer || null,
        run: pe.run || null,
      };
    }
  }

  const hasPrompt = typeof adapter?.promptText === 'function' ? Boolean(adapter.promptText(pane)) : false;
  if (hasPrompt) {
    // Fallback promptText alone cannot positively identify scope or selected action.
    return {
      focus: 'prompt',
      prompt: {
        recognized: false,
        scope: null,
        request_id: null,
        action: null,
        action_visible: false,
        allowed_actions: [],
        content_digest: null,
      },
      composer: null,
      run: null,
    };
  }

  const isReady = typeof adapter?.readyText === 'function' ? Boolean(adapter.readyText(session, pane)) : false;
  const keyClass = typeof adapter?.managedTurnClassifyKey === 'function'
    ? adapter.managedTurnClassifyKey(session, pane, 'Enter')
    : 'unknown';

  const composerFound = isReady || keyClass === 'noop' || keyClass === 'submit';
  return {
    focus: composerFound ? 'composer' : 'unknown',
    prompt: null,
    composer: composerFound
      ? {
          found: true,
          focused: true,
          empty: keyClass === 'noop' || (isReady && keyClass !== 'submit'),
          draft_text: null,
          draft_digest: null,
          paste_indicator: false,
          idle_footer: isReady,
        }
      : null,
    run: null,
  };
}

function makeRefusal(reason, extra = {}) {
  return Object.assign(new Error(reason), {
    status: 409,
    refused: true,
    no_effect: true,
    reason,
    ...extra,
  });
}

function createLeadTerminalController(deps = {}) {
  const getSession = deps.getSession || ((name) => deps.sessions?.[name] || null);
  const getSessions = deps.getSessions || (() => Object.values(deps.sessions || {}));
  const getAdapter = deps.getAdapter || ((cli) => deps.adapters?.[cli] || null);
  const withSessionLock = deps.withSessionLock || (async (_name, fn) => fn());
  const withHookLock = deps.withHookLock || (async (_name, fn) => fn());
  const persistSessions = deps.persistSessions || (async () => {});
  const readPane = deps.pane || (() => { throw new Error('pane unavailable'); });
  const runTmux = deps.tmux || (() => ({ ok: false, status: 1, stdout: '', stderr: 'tmux unavailable' }));
  const archiveFenced = deps.archiveFenced || (() => false);
  const emitEvent = deps.emitEvent || (async () => {});
  const hasSpooledEvent = deps.hasSpooledEvent || null;
  const now = deps.now || (() => Date.now());
  const randomUUID = deps.randomUUID || (() => crypto.randomUUID());
  const observeEvidence = deps.observePane || defaultObservePane;
  const checkFreshProviderRun = deps.checkFreshProviderRun || null;
  const log = deps.log || (() => {});

  const relayQueues = new Map();

  function safePane(name) {
    try { return readPane(name); } catch { return null; }
  }

  function buildPromptId(paneGen, epoch, prompt, contentDigest) {
    if (prompt.request_id) return String(prompt.request_id);
    const suffix = contentDigest ? contentDigest.slice(0, 12) : 'opaque';
    return `ep:${paneGen}:${epoch}:${suffix}`;
  }

  function isSamePrompt(active, prompt, paneGen, contentDigest, turnId) {
    if (!active || active.pane_generation !== paneGen) return false;
    if (prompt.request_id || active.provider_request_id) {
      if ((prompt.request_id || null) !== (active.provider_request_id || null)) return false;
    }
    if (contentDigest && active.content_digest && contentDigest !== active.content_digest) return false;
    if ((prompt.scope || 'permission_prompt') !== active.scope) return false;
    if (turnId && active.turn_id && turnId !== active.turn_id) return false;
    return true;
  }

  function enqueuePromptEvent(session, lt, fields) {
    const id = randomUUID();
    const event = {
      delivery_id: id,
      event_id: id,
      type: fields.type,
      ...(fields.notification_type ? { notification_type: fields.notification_type } : {}),
      session: session.name,
      thread_id: session.thread_id || null,
      enrollment_id: lt.enrollment_id || session.enrollment_id || null,
      prompt_id: fields.prompt_id,
      epoch: fields.epoch,
      pane_generation: fields.pane_generation,
      turn_id: fields.turn_id ?? null,
      action: fields.action ?? null,
      supersedes_id: fields.supersedes_id ?? null,
      receipt_id: fields.receipt_id ?? null,
      reason: fields.reason ?? null,
      prepared: true,
      created_at: now(),
      relayed: false,
    };
    lt.pending_events.push(event);
    return event;
  }

  function canClearPromptOnEvidence(session, lt, active, evidence, adapter, pane) {
    if (!active) return { clear: false };
    if (evidence.prompt?.recognized || evidence.focus === 'prompt') return { clear: false };
    // Never clear while an unrecognized prompt is still on screen.
    if (typeof adapter?.promptText === 'function' && adapter.promptText(pane)) {
      return { clear: false };
    }

    const owned = getOwnedDraftInfo(session, lt);
    const expectedDraftDigest = active.pending_dismissal?.draft_digest || owned?.draft_digest || null;
    const composer = evidence.composer;

    // Antigravity: restored exact receipt-owned draft with matched prompt gone clears hold
    // even when the idle footer is hidden.
    if (
      (typeof adapter?.idleTurnState === 'function' || composer?.idle_footer === false)
      && evidence.focus === 'composer'
      && composer?.found
      && expectedDraftDigest
      && composer.draft_digest === expectedDraftDigest
    ) {
      return { clear: true, reason: 'draft_restored' };
    }

    if (evidence.focus === 'composer' && composer?.found) {
      if (active.pending_dismissal && active.pending_dismissal.prompt_id === active.id) {
        return { clear: true, reason: 'dismissed' };
      }
      if (composer.idle_footer !== false) {
        return { clear: true, reason: 'ready' };
      }
    }

    if (typeof adapter?.readyText === 'function' && adapter.readyText(session, pane)) {
      return { clear: true, reason: active.pending_dismissal ? 'dismissed' : 'ready' };
    }

    return { clear: false };
  }

  // Settles a permission prompt that a model picker covered, once the evidence shows nothing covers it any more.
  function settleHeldPromptLocked(session, lt, evidence, adapter, pane) {
    const held = lt.held_prompt;
    if (!held) return false;
    const check = canClearPromptOnEvidence(session, lt, held, evidence, adapter, pane);
    if (!check.clear) return false;
    retirePromptId(lt, held.id);
    lt.held_prompt = null;
    enqueuePromptEvent(session, lt, {
      type: 'prompt-cleared',
      prompt_id: held.id,
      epoch: held.epoch,
      pane_generation: held.pane_generation,
      turn_id: held.turn_id,
      receipt_id: held.receipt_id || null,
      reason: check.reason,
    });
    return true;
  }

  /**
   * Observe pane under already-held session + hook locks and persist any
   * prompt open/replacement/clear transitions. Returns whether relay is needed.
   */
  async function observePaneLocked(session, pane, adapter) {
    if (!session || !isSessionEnrolled(session, deps.isEnrolled)) return { changed: false, relayNeeded: false };
    if (typeof pane !== 'string') return { changed: false, relayNeeded: false };

    const lt = ensureLeadTerminal(session);
    const paneGen = session.pane_generation || 1;
    const evidence = observeEvidence(session, pane, adapter);
    const runTurnId = getActiveTurnId(session, evidence);
    let changed = false;

    if (evidence.focus === 'prompt' && evidence.prompt?.recognized) {
      const p = evidence.prompt;
      const contentDigest = promptContentDigest(p);
      const scope = p.scope || 'permission_prompt';
      const action = p.action ?? null;
      const actionVisible = Boolean(p.action_visible !== false && action);
      const allowedActions = Array.isArray(p.allowed_actions) ? [...p.allowed_actions] : [];
      const actionKeys = p.action_keys && typeof p.action_keys === 'object' ? structuredClone(p.action_keys) : null;
      const actionRow = Number.isInteger(p.action_line) ? p.action_line : (Number.isInteger(p.action_row) ? p.action_row : null);

      const sameAction = scope !== MODEL_PICKER_SCOPE
        || (lt.active_prompt?.focus_confirmed && lt.active_prompt.action_row === actionRow);
      if (sameAction && isSamePrompt(lt.active_prompt, p, paneGen, contentDigest, runTurnId)) {
        if (
          lt.active_prompt.action !== action
          || lt.active_prompt.action_visible !== actionVisible
          || (lt.active_prompt.action_row ?? null) !== actionRow
          || !lt.active_prompt.focus_confirmed
          || JSON.stringify(lt.active_prompt.action_keys || null) !== JSON.stringify(actionKeys)
        ) {
          lt.active_prompt.action = action;
          lt.active_prompt.action_visible = actionVisible;
          lt.active_prompt.action_row = actionRow;
          lt.active_prompt.allowed_actions = allowedActions;
          lt.active_prompt.action_keys = actionKeys;
          lt.active_prompt.focus_confirmed = true;
          changed = true;
        }
        if (lt.pending_observation) {
          lt.pending_observation = false;
          changed = true;
        }
      } else if (scope !== MODEL_PICKER_SCOPE && lt.active_prompt?.scope === MODEL_PICKER_SCOPE && lt.held_prompt
        && isSamePrompt(lt.held_prompt, p, paneGen, contentDigest, runTurnId)) {
        // The permission prompt the picker covered is on screen again: it never stopped being open at the hub.
        retirePromptId(lt, lt.active_prompt.id);
        lt.active_prompt = lt.held_prompt;
        lt.held_prompt = null;
        lt.pending_observation = false;
        changed = true;
      } else {
        // A model picker never reaches the hub: one opening over a permission prompt only covers it (that prompt keeps
        // its hold and card), and a permission prompt replacing a picker supersedes the prompt the picker covered.
        const prior = lt.active_prompt;
        const priorIsPicker = prior?.scope === MODEL_PICKER_SCOPE;
        let supersedesId = null;
        if (scope === MODEL_PICKER_SCOPE) {
          if (prior && !priorIsPicker) lt.held_prompt = prior;
          else if (priorIsPicker) retirePromptId(lt, prior.id);
        } else {
          const covered = priorIsPicker ? lt.held_prompt : null;
          supersedesId = priorIsPicker ? (covered?.id || null) : (prior?.id || null);
          if (prior) retirePromptId(lt, prior.id);
          if (covered) retirePromptId(lt, covered.id);
          lt.held_prompt = null;
        }

        lt.prompt_epoch += 1;
        const promptId = buildPromptId(paneGen, lt.prompt_epoch, p, contentDigest);
        const receiptId = getOwnedDraftInfo(session, lt)?.receipt_id || null;

        lt.active_prompt = {
          id: promptId,
          provider_request_id: p.request_id ? String(p.request_id) : null,
          epoch: lt.prompt_epoch,
          pane_generation: paneGen,
          turn_id: runTurnId,
          scope,
          action,
          allowed_actions: allowedActions,
          action_keys: actionKeys,
          content_digest: contentDigest,
          action_visible: actionVisible,
          action_row: actionRow,
          focus_confirmed: true,
          opened_at: now(),
          receipt_id: receiptId,
          pending_dismissal: null,
        };
        lt.pending_observation = false;
        if (scope !== MODEL_PICKER_SCOPE) enqueuePromptEvent(session, lt, {
          type: 'prompt',
          notification_type: 'permission_prompt',
          prompt_id: promptId,
          epoch: lt.prompt_epoch,
          pane_generation: paneGen,
          turn_id: runTurnId,
          action,
          supersedes_id: supersedesId,
          receipt_id: receiptId,
          reason: supersedesId ? 'replaced' : 'observed',
        });
        changed = true;
      }
    } else if (lt.active_prompt) {
      const clearCheck = canClearPromptOnEvidence(session, lt, lt.active_prompt, evidence, adapter, pane);
      if (clearCheck.clear) {
        const frozen = lt.active_prompt;
        retirePromptId(lt, frozen.id);
        lt.active_prompt = null;
        if (frozen.scope !== MODEL_PICKER_SCOPE) enqueuePromptEvent(session, lt, {
          type: 'prompt-cleared',
          prompt_id: frozen.id,
          epoch: frozen.epoch,
          pane_generation: frozen.pane_generation,
          turn_id: frozen.turn_id,
          receipt_id: frozen.receipt_id || null,
          reason: clearCheck.reason,
        });
        changed = true;
      } else if (lt.active_prompt.scope === MODEL_PICKER_SCOPE && lt.active_prompt.focus_confirmed) {
        lt.active_prompt.focus_confirmed = false;
        changed = true;
      }
    }
    // A permission prompt a picker covered settles through the same evidence-based clear once nothing covers it.
    if (!(evidence.focus === 'prompt' && evidence.prompt?.recognized) && lt.held_prompt && lt.active_prompt?.scope !== MODEL_PICKER_SCOPE) {
      if (settleHeldPromptLocked(session, lt, evidence, adapter, pane)) changed = true;
    }

    if (changed) await persistSessions();
    const relayNeeded = lt.pending_events.some(e => !e.relayed);
    return { changed, relayNeeded, evidence };
  }

  /**
   * Relay any persisted, un-relayed prompt events outside the session input lock.
   * Serialized per session to preserve event order without blocking handleKey/submit.
   */
  async function relayPendingEvents(name) {
    const previous = relayQueues.get(name) || Promise.resolve();
    const run = previous.catch(() => {}).then(async () => {
      const snapshot = await withHookLock(name, async () => {
        const session = getSession(name);
        if (!session?.lead_terminal?.pending_events?.length) return [];
        return session.lead_terminal.pending_events.filter(e => !e.relayed).map(e => ({ ...e }));
      });
      if (!snapshot.length) return { relayed: 0 };

      let relayedCount = 0;
      for (const event of snapshot) {
        const { relayed: _ignored, ...wireEvent } = event;
        let handedOff = false;
        try {
          await emitEvent(wireEvent);
          handedOff = true;
        } catch (error) {
          log(error);
          const isRefusal = Boolean(error?.refused || (error?.status >= 400 && error?.status < 500));
          if (!isRefusal && typeof hasSpooledEvent === 'function') {
            try {
              handedOff = Boolean(await hasSpooledEvent(wireEvent.delivery_id));
            } catch {
              handedOff = false;
            }
          }
          if (!handedOff) break;
        }
        relayedCount += 1;
        await withHookLock(name, async () => {
          const session = getSession(name);
          const list = session?.lead_terminal?.pending_events;
          if (!list) return;
          const idx = list.findIndex(e => e.delivery_id === event.delivery_id || e.event_id === event.event_id);
          if (idx !== -1) {
            list.splice(idx, 1);
            await persistSessions();
          }
        });
      }
      return { relayed: relayedCount };
    });
    relayQueues.set(name, run);
    try { return await run; } finally {
      if (relayQueues.get(name) === run) relayQueues.delete(name);
    }
  }

  function scheduleRelay(name) {
    relayPendingEvents(name).catch(error => log(error));
  }

  /**
   * Observe a session's pane under locks, persist changes, and relay outside lock.
   * Caller must NOT hold withSessionLock or withHookLock.
   */
  async function observePane(name, { waitRelay = false } = {}) {
    const result = await withSessionLock(name, () => withHookLock(name, async () => {
      const session = getSession(name);
      if (!session || session.status !== 'ready' || session.end_reason) return { changed: false, relayNeeded: false };
      const pane = safePane(name);
      if (pane === null) return { changed: false, relayNeeded: false };
      const adapter = getAdapter(session.cli);
      return observePaneLocked(session, pane, adapter);
    }));

    if (result.relayNeeded) {
      if (waitRelay) await relayPendingEvents(name);
      else scheduleRelay(name);
    }
    return result;
  }

  /**
   * Locked variant for callers that already hold withHookLock (e.g. service.hook()).
   * Caller must relay outside locks if `relayNeeded` is true.
   */
  async function onUnscopedPromptNotificationLocked(session, pane = null, adapter = null) {
    if (!session || !isSessionEnrolled(session, deps.isEnrolled)) return { changed: false, relayNeeded: false };
    const lt = ensureLeadTerminal(session);
    lt.pending_observation = true;
    await persistSessions();
    if (typeof pane === 'string') {
      return observePaneLocked(session, pane, adapter || getAdapter(session.cli));
    }
    return { changed: true, relayNeeded: lt.pending_events.some(e => !e.relayed) };
  }

  /**
   * Unscoped legacy permission notifications on an enrolled session never gain
   * an epoch or emit an open event directly; they only request fresh observation.
   * Caller must NOT hold withSessionLock or withHookLock.
   */
  async function onUnscopedPromptNotification(name, { waitRelay = false } = {}) {
    await withHookLock(name, async () => {
      const session = getSession(name);
      if (!session || !isSessionEnrolled(session, deps.isEnrolled)) return;
      await onUnscopedPromptNotificationLocked(session);
    });
    return observePane(name, { waitRelay });
  }

  /**
   * Locked variant: freeze and clear an open prompt on turn-end/readiness only if
   * full frozen ownership (prompt_id, pane_generation, turn_id) matches.
   * Caller must hold withHookLock (and withSessionLock if concurrent with input)
   * and relay outside locks when `relayNeeded` is true.
   */
  async function clearPromptIfOwnedLocked(session, match = {}) {
    if (!session || !isSessionEnrolled(session, deps.isEnrolled)) return { cleared: false, relayNeeded: false, reason: 'not_enrolled' };
    const lt = ensureLeadTerminal(session);

    // A permission prompt that a model picker covers settles through this same matched clear.
    const clearHeld = (heldMatch) => {
      const held = lt.held_prompt;
      if (!held || held.pane_generation !== heldMatch.pane_generation) return false;
      if (held.turn_id !== null && held.turn_id !== (heldMatch.turn_id ?? null)) return false;
      retirePromptId(lt, held.id);
      lt.held_prompt = null;
      enqueuePromptEvent(session, lt, {
        type: 'prompt-cleared',
        prompt_id: held.id,
        epoch: held.epoch,
        pane_generation: held.pane_generation,
        turn_id: held.turn_id,
        receipt_id: held.receipt_id || null,
        reason: match.reason || 'turn_ended',
      });
      return true;
    };
    if (lt.held_prompt && match.prompt_id === lt.held_prompt.id) {
      if (match.epoch !== undefined && lt.held_prompt.epoch !== match.epoch) return { cleared: false, relayNeeded: false, reason: 'epoch_mismatch' };
      const heldId = lt.held_prompt.id;
      if (!clearHeld(match)) return { cleared: false, relayNeeded: false, reason: 'turn_mismatch' };
      await persistSessions();
      return { cleared: true, relayNeeded: true, prompt_id: heldId };
    }

    const active = lt.active_prompt;
    if (!active) return { cleared: false, relayNeeded: false, reason: 'no_active_prompt' };

    if (!match.prompt_id) {
      return { cleared: false, relayNeeded: false, reason: 'prompt_id_required' };
    }
    if (active.id !== match.prompt_id) {
      return { cleared: false, relayNeeded: false, reason: 'prompt_id_mismatch' };
    }
    if (match.pane_generation === undefined || active.pane_generation !== match.pane_generation) {
      return { cleared: false, relayNeeded: false, reason: 'pane_generation_mismatch' };
    }
    if (match.epoch !== undefined && active.epoch !== match.epoch) {
      return { cleared: false, relayNeeded: false, reason: 'epoch_mismatch' };
    }
    if (active.turn_id !== null && match.turn_id !== active.turn_id) {
      return { cleared: false, relayNeeded: false, reason: 'turn_mismatch' };
    }

    retirePromptId(lt, active.id);
    lt.active_prompt = null;
    if (active.scope === MODEL_PICKER_SCOPE) {
      const heldCleared = clearHeld({ pane_generation: match.pane_generation, turn_id: match.turn_id });
      await persistSessions();
      return { cleared: true, relayNeeded: heldCleared, prompt_id: active.id };
    }
    enqueuePromptEvent(session, lt, {
      type: 'prompt-cleared',
      prompt_id: active.id,
      epoch: active.epoch,
      pane_generation: active.pane_generation,
      turn_id: active.turn_id,
      receipt_id: active.receipt_id || null,
      reason: match.reason || 'turn_ended',
    });
    await persistSessions();
    return { cleared: true, relayNeeded: true, prompt_id: active.id };
  }

  /**
   * Freeze and clear an open prompt on turn-end/readiness if full ownership matches.
   * An old completion must never clear a newer prompt.
   * Caller must NOT hold withSessionLock or withHookLock.
   */
  async function clearPromptIfOwned(name, match = {}, { waitRelay = false } = {}) {
    const res = await withSessionLock(name, () => withHookLock(name, async () => {
      const session = getSession(name);
      return clearPromptIfOwnedLocked(session, match);
    }));

    if (res.cleared && res.relayNeeded) {
      if (waitRelay) await relayPendingEvents(name);
      else scheduleRelay(name);
    }
    return res;
  }

  function validatePermissionResponse(session, lt, evidence, captured, keys, adapter) {
    const active = lt.active_prompt;
    if (!active || evidence.focus !== 'prompt' || !evidence.prompt?.recognized) {
      return { ok: false, reason: 'no_recognized_prompt' };
    }
    const paneGen = session.pane_generation || 1;
    if (captured.pane_generation !== paneGen || active.pane_generation !== paneGen) {
      return { ok: false, reason: 'pane_generation_mismatch' };
    }
    if (!captured.id || captured.id !== active.id) {
      return { ok: false, reason: 'prompt_id_mismatch' };
    }
    if (captured.epoch !== undefined && captured.epoch !== active.epoch) {
      return { ok: false, reason: 'prompt_epoch_mismatch' };
    }
    if (!evidence.prompt.action_visible || !evidence.prompt.action) {
      return { ok: false, reason: 'selected_action_not_visible' };
    }
    if (typeof captured.action !== 'string' || !captured.action || captured.action !== evidence.prompt.action) {
      return { ok: false, reason: 'selected_action_mismatch' };
    }
    if (evidence.prompt.scope === MODEL_PICKER_SCOPE || active.scope === MODEL_PICKER_SCOPE || captured.scope === MODEL_PICKER_SCOPE) {
      // Back closes the picker only: the captured scope must be the active and the live scope, plus the exact epoch,
      // the visible Back row and no key but Escape.
      if (captured.scope !== MODEL_PICKER_SCOPE || active.scope !== MODEL_PICKER_SCOPE || evidence.prompt.scope !== MODEL_PICKER_SCOPE) {
        return { ok: false, reason: 'prompt_scope_mismatch' };
      }
      if (captured.label !== undefined && captured.label !== 'Back') return { ok: false, reason: 'prompt_scope_mismatch' };
      if (!Number.isInteger(captured.epoch) || captured.epoch !== active.epoch) return { ok: false, reason: 'prompt_epoch_mismatch' };
      const row = Number.isInteger(evidence.prompt.action_line) ? evidence.prompt.action_line : evidence.prompt.action_row;
      if (!Number.isInteger(row) || !Number.isInteger(captured.action_row) || captured.action_row !== row || active.action_row !== row) {
        return { ok: false, reason: 'selected_action_row_mismatch' };
      }
      if (promptContentDigest(evidence.prompt) !== active.content_digest) return { ok: false, reason: 'prompt_content_mismatch' };
      if (keys !== 'Escape') return { ok: false, reason: 'key_not_permitted_for_action' };
    }
    if (!isKeyPermittedForPromptAction(session, adapter, evidence.prompt, keys)) {
      return { ok: false, reason: 'key_not_permitted_for_action' };
    }
    return { ok: true };
  }

  function validateInterruptRequest(session, lt, evidence, captured, keys) {
    if (!INTERRUPT_KEYS.has(keys)) {
      return { ok: false, reason: 'invalid_interrupt_key' };
    }
    if (!captured || typeof captured !== 'object') {
      return { ok: false, reason: 'interrupt_scope_required' };
    }
    const paneGen = session.pane_generation || 1;
    if (captured.pane_generation !== paneGen) {
      return { ok: false, reason: 'pane_generation_mismatch' };
    }
    if (evidence.focus === 'prompt' || evidence.focus === 'modal' || evidence.prompt?.recognized || lt.active_prompt) {
      return { ok: false, reason: 'dialog_has_focus' };
    }
    if (evidence.focus !== 'composer' && evidence.focus !== 'runtime' && evidence.runtime_focused !== true) {
      return { ok: false, reason: 'focus_unconfirmed' };
    }

    const currentTurnId = getActiveTurnId(session, evidence);
    const currentPendingId = getPendingInputId(session, evidence);

    if (captured.turn_id) {
      if (currentTurnId !== captured.turn_id) {
        return { ok: false, reason: 'displayed_run_mismatch' };
      }
      return { ok: true };
    }

    if (captured.pending_input_id) {
      // Pending-only key cannot authorize interruption after that input starts a run.
      if (currentTurnId) {
        return { ok: false, reason: 'pending_only_run_started' };
      }
      if (currentPendingId !== captured.pending_input_id) {
        return { ok: false, reason: 'pending_input_mismatch' };
      }
      return { ok: true };
    }

    return { ok: false, reason: 'interrupt_identity_missing' };
  }

  function mergeProviderRunState(evidence, providerState) {
    if (!providerState || typeof providerState !== 'object') return evidence;
    const baseRun = evidence.run ? { ...evidence.run } : {};
    if (isRunExplicitlyEndedOrUnknown(providerState)) {
      return {
        ...evidence,
        run: {
          ...baseRun,
          active: false,
          idle: Boolean(providerState.idle),
          status: providerState.status || 'ended',
          receipt_turn_id: null,
          turn_id: null,
          pending_input_id: providerState.pending_input_id ?? null,
        },
      };
    }
    const freshTurnId = providerState.receipt_turn_id || providerState.turn_id || null;
    if (freshTurnId) {
      return {
        ...evidence,
        run: {
          ...baseRun,
          active: true,
          idle: false,
          receipt_turn_id: providerState.receipt_turn_id || freshTurnId,
          turn_id: providerState.turn_id || freshTurnId,
          pending_input_id: providerState.pending_input_id ?? baseRun.pending_input_id ?? null,
        },
      };
    }
    return evidence;
  }

  function isSameInterruptTarget(existing, captured) {
    if (!existing || !captured) return false;
    if (existing.pane_generation !== captured.pane_generation) return false;
    if (captured.turn_id) return existing.turn_id === captured.turn_id;
    if (captured.pending_input_id) return !existing.turn_id && existing.pending_input_id === captured.pending_input_id;
    return false;
  }

  /**
   * Guarded terminal key entry point. Runs under session + hook locks.
   * Persists intent/dismissal before sending keys, rechecks fresh pane & run
   * immediately before keypress, and relays any resulting events outside lock.
   */
  /**
   * Lock-held key handler. Caller must already hold withSessionLock + withHookLock.
   * Returns `{ result, relayNeeded }`.
   */
  async function handleKeyLocked(session, request = {}, relayState = { needed: false }, manual = null) {
    const keys = typeof request === 'string' ? request : request.keys;
    if (typeof keys !== 'string' || !keys) {
      throw Object.assign(new Error('keys required'), { status: 400 });
    }
    if (!session) throw Object.assign(new Error('session not found'), { status: 404 });
    const name = session.name;
    if (session.end_reason) throw Object.assign(new Error(session.end_reason), { status: 409 });
    if (session.status !== 'ready') throw Object.assign(new Error('session is not ready'), { status: 409 });

    const isCompacting = Boolean(session.compacting && !session.compacting.cancelling);
    if (isCompacting && !request.permission_prompt) {
      throw Object.assign(new Error('session is compacting'), { status: 409 });
    }

    const lt = ensureLeadTerminal(session);
    const adapter = getAdapter(session.cli);
    const capture = manual ? () => {
      try { return manual.capture(); } catch { return null; }
    } : () => safePane(name);
    const sendKey = () => runTmux(manual
      ? ['send-keys', '-t', manual.target, '--', keys]
      : ['send-keys', '-t', name, keys]);
    const pane = capture();
    if (pane === null) throw makeRefusal('pane_unavailable');

    // Synchronize prompt observation before classifying the key.
    const obs = await observePaneLocked(session, pane, adapter);
    if (obs.relayNeeded) relayState.needed = true;
    const evidence = obs.evidence || observeEvidence(session, pane, adapter);

    // 1. Permission response path (allowed even while compaction watcher is paused)
    if (request.permission_prompt) {
      const check = validatePermissionResponse(session, lt, evidence, request.permission_prompt, keys, adapter);
      if (!check.ok) throw makeRefusal(check.reason);

      const active = lt.active_prompt;
      const savedPromptId = active.id;
      const savedEpoch = active.epoch;
      const owned = getOwnedDraftInfo(session, lt);
      active.pending_dismissal = {
        key: keys,
        prompt_id: savedPromptId,
        epoch: savedEpoch,
        pane_generation: active.pane_generation,
        turn_id: active.turn_id,
        receipt_id: active.receipt_id || owned?.receipt_id || null,
        draft_digest: owned?.draft_digest || null,
        at: now(),
      };
      await persistSessions();

      // Immediately after durable save and before keypress, capture a fresh pane
      // and reclassify epoch, selected action, and permitted action for that key.
      const freshPane = capture();
      if (freshPane === null) {
        if (lt.active_prompt?.id === savedPromptId) lt.active_prompt.pending_dismissal = null;
        lt.last_refusal = { kind: 'permission_response', reason: 'pane_unavailable', prompt_id: savedPromptId, epoch: savedEpoch, at: now() };
        await persistSessions();
        throw makeRefusal('pane_unavailable');
      }
      const freshObs = await observePaneLocked(session, freshPane, adapter);
      if (freshObs.relayNeeded) relayState.needed = true;
      const freshEvidence = freshObs.evidence || observeEvidence(session, freshPane, adapter);

      let recheck = validatePermissionResponse(session, lt, freshEvidence, request.permission_prompt, keys, adapter);
      const epochChanged = !lt.active_prompt || lt.active_prompt.id !== savedPromptId || lt.active_prompt.epoch !== savedEpoch;
      // The observation above can await a save after its own capture. For the picker, recapture and validate once more
      // with no await between this check, the Archive fence and the key, so a screen that changed meanwhile gets no key.
      if (recheck.ok && !epochChanged && lt.active_prompt.scope === MODEL_PICKER_SCOPE) {
        const livePane = capture();
        recheck = livePane === null
          ? { ok: false, reason: 'pane_unavailable' }
          : validatePermissionResponse(session, lt, observeEvidence(session, livePane, adapter), request.permission_prompt, keys, adapter);
      }
      const fenced = archiveFenced(session.thread_id);
      if (fenced || !recheck.ok || epochChanged) {
        const refusalReason = fenced ? 'thread_archiving' : (!recheck.ok ? recheck.reason : 'prompt_epoch_changed');
        if (lt.active_prompt?.pending_dismissal?.prompt_id === savedPromptId) {
          lt.active_prompt.pending_dismissal = null;
        }
        lt.last_refusal = { kind: 'permission_response', reason: refusalReason, prompt_id: savedPromptId, epoch: savedEpoch, at: now() };
        await persistSessions();
        throw makeRefusal(refusalReason);
      }

      try { manual?.beforeWrite(); }
      catch (error) {
        if (lt.active_prompt?.pending_dismissal?.prompt_id === savedPromptId) lt.active_prompt.pending_dismissal = null;
        await persistSessions();
        throw error;
      }
      const sendRes = sendKey();
      if (!sendRes.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });

      // Re-observe immediately to see if prompt already cleared synchronously.
      const postPane = capture();
      if (postPane !== null) {
        const postObs = await observePaneLocked(session, postPane, adapter);
        if (postObs.relayNeeded) relayState.needed = true;
      }
      return {
        relayNeeded: relayState.needed,
        result: {
          ok: true,
          kind: 'permission_response',
          prompt_id: savedPromptId,
          compacting: Boolean(session.compacting),
          no_turn_change: true,
        },
      };
    }

    // A model picker, whole or only partly drawn, takes no unscoped key: only the scoped Back above can close it.
    if (isModelPickerEvidence(evidence) && !request.interrupt) {
      throw makeRefusal('prompt_scope_required');
    }

    // 2. Runtime interruption path
    if (request.interrupt || INTERRUPT_KEYS.has(keys)) {
      if (!request.interrupt && (evidence.focus === 'prompt' || evidence.prompt?.recognized || lt.active_prompt)) {
        throw makeRefusal('prompt_scope_required');
      }
      const existing = lt.active_interrupt;
      if (existing && (existing.status === 'sent' || existing.status === 'persisted') && isSameInterruptTarget(existing, request.interrupt)) {
        throw makeRefusal('interrupt_already_pending', {
          intent_id: existing.intent_id,
          interrupt_status: existing.status,
        });
      }

      const check = validateInterruptRequest(session, lt, evidence, request.interrupt, keys);
      if (!check.ok) throw makeRefusal(check.reason);

      const intent = {
        intent_id: randomUUID(),
        key: keys,
        pane_generation: request.interrupt.pane_generation,
        turn_id: request.interrupt.turn_id || null,
        pending_input_id: request.interrupt.pending_input_id || null,
        status: 'persisted',
        outcome: null,
        created_at: now(),
        sent_at: null,
        settled_at: null,
      };
      lt.active_interrupt = intent;
      await persistSessions();

      // Await any fresh provider evidence FIRST, then capture the latest pane
      // immediately before pre-key classification and keypress.
      const providerState = typeof checkFreshProviderRun === 'function'
        ? await checkFreshProviderRun(session, intent)
        : null;

      const freshPane = capture();
      if (freshPane === null) {
        intent.status = 'refused';
        intent.outcome = 'pane_unavailable';
        await persistSessions();
        throw makeRefusal('pane_unavailable');
      }
      const freshObs = await observePaneLocked(session, freshPane, adapter);
      if (freshObs.relayNeeded) relayState.needed = true;
      let freshEvidence = freshObs.evidence || observeEvidence(session, freshPane, adapter);
      freshEvidence = mergeProviderRunState(freshEvidence, providerState);

      const recheck = validateInterruptRequest(session, lt, freshEvidence, request.interrupt, keys);
      const fenced = archiveFenced(session.thread_id);
      if (fenced || !recheck.ok) {
        intent.status = 'refused';
        intent.outcome = fenced ? 'thread_archiving' : recheck.reason;
        await persistSessions();
        throw makeRefusal(intent.outcome);
      }

      try { manual?.beforeWrite(); }
      catch (error) {
        intent.status = 'refused';
        intent.outcome = error.code || 'typing_stale';
        await persistSessions();
        throw error;
      }
      const sendRes = sendKey();
      if (!sendRes.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });

      intent.status = 'sent';
      intent.sent_at = now();
      await persistSessions();
      return {
        relayNeeded: relayState.needed,
        result: {
          ok: true,
          kind: 'interrupt',
          intent_id: intent.intent_id,
          status: 'sent',
          compacting: Boolean(session.compacting),
        },
      };
    }

    // 3. Unscoped keys when focus indicates a prompt must fail closed.
    if (evidence.focus === 'prompt' || evidence.prompt?.recognized || lt.active_prompt) {
      throw makeRefusal('prompt_scope_required');
    }

    // 4. Claude immediate recall protection
    if (RECALL_KEYS.has(keys) && isClaudeRecallProtected(session, lt)) {
      throw makeRefusal('claude_recall_protected');
    }

    // 5. Submission-capable keys on enrolled lead
    if (isSubmissionKey(keys, session.cli, adapter)) {
      if (evidence.focus !== 'composer' || !evidence.composer?.found || !evidence.composer?.focused) {
        throw makeRefusal('composer_not_focused');
      }
      const ownedInfo = getOwnedDraftInfo(session, lt);
      if (evidence.composer.empty === true && !ownedInfo) {
        return { relayNeeded: relayState.needed, result: { ok: true, noop: true, compacting: Boolean(session.compacting) } };
      }
      if (!ownedInfo) {
        throw makeRefusal('browser_draft_submission_disabled', {
          guidance: 'copy_to_chat_and_clear',
        });
      }
      if (SUBMISSION_KEYS.has(keys)) {
        const pasteRecord = ownedInfo.paste_record || null;
        const receipt = session.lead_input?.receipts?.[ownedInfo.receipt_id] || null;
        const receiptText = typeof receipt?.text === 'string'
          ? receipt.text
          : (typeof ownedInfo.draft_text === 'string' ? ownedInfo.draft_text : null);
        const target = manual?.target || name;
        const actRes = runTmux(['display', '-p', '-t', target, ownPaste.CLIENT_ACTIVITY_FORMAT]);
        const currentActivity = actRes?.ok ? ownPaste.parseClientActivity(actRes.stdout) : null;
        const cont = pasteRecord
          ? ownPaste.continuity({
              session_instance: session.session_instance,
              pane_generation: session.pane_generation || 1,
              physical: pasteRecord.physical,
              // Allow the typing stamp change caused by this browser Enter itself.
              typing_stamp: pasteRecord.typing_stamp ?? null,
              client_activity: currentActivity,
            }, pasteRecord)
          : { ok: false, reason: 'no_paste_record' };
        const landedNow = Boolean(!evidence.composer.empty || evidence.composer.paste_indicator);
        const unedited = Boolean(
          pasteRecord
          && receiptText !== null
          && landedNow
          && cont.ok
          && !ownPaste.contradicts(evidence.composer.draft_text, receiptText)
        );
        if (unedited) {
          if (archiveFenced(session.thread_id)) throw makeRefusal('thread_archiving');
          if (lt.owned_draft && lt.owned_draft.receipt_id === ownedInfo.receipt_id) {
            lt.owned_draft.possible_enter = true;
            lt.owned_draft.at = now();
          } else {
            lt.owned_draft = {
              receipt_id: ownedInfo.receipt_id,
              draft_digest: ownedInfo.draft_digest || sha256(receiptText),
              draft_text: receiptText,
              pane_generation: session.pane_generation || 1,
              possible_enter: true,
              paste_record: pasteRecord,
              at: now(),
            };
          }
          if (receipt) {
            receipt.enter_attempted = true;
            receipt.disposition = 'pending';
            receipt.updated_at = new Date().toISOString();
          }
          await persistSessions();
          manual?.beforeWrite();
          const sendRes = sendKey();
          if (!sendRes.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
          return {
            relayNeeded: relayState.needed,
            result: {
              ok: true,
              kind: 'owned_draft_enter',
              receipt_id: ownedInfo.receipt_id,
              possible_enter: true,
              compacting: Boolean(session.compacting),
            },
          };
        }
      }
      throw makeRefusal('owned_draft_pending', {
        guidance: 'owned_draft_pending',
      });
    }

    // 6. On an owned draft, fail closed for keys not positively safe to navigate.
    if (hasOwnedDraft(session, lt) && !isSafeNavigationKey(keys)) {
      throw makeRefusal('owned_draft_protected', { guidance: 'owned_draft_pending' });
    }

    // 7. Normal terminal editing / navigation outside owned draft
    if (archiveFenced(session.thread_id)) throw makeRefusal('thread_archiving');
    manual?.beforeWrite();
    const sendRes = sendKey();
    if (!sendRes.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
    return { relayNeeded: relayState.needed, result: { ok: true, compacting: Boolean(session.compacting) } };
  }

  /**
   * Guarded key entry point. Enforces admission, captures fresh pane/provider evidence
   * immediately before keypress, and relays any resulting events outside lock.
   */
  async function handleKey(name, request = {}) {
    const relayState = { needed: false };
    try {
      return await withSessionLock(name, () => withHookLock(name, async () => {
        const session = getSession(name);
        const out = await handleKeyLocked(session, request, relayState);
        return out.result;
      }));
    } finally {
      if (relayState.needed) scheduleRelay(name);
    }
  }

  /**
   * Locked variant of interrupt reconciliation. Caller holds session + hook locks.
   */
  async function reconcileInterruptionLocked(session, providerEvidence = {}) {
    if (!session?.lead_terminal?.active_interrupt) {
      return { settled: false, reason: 'no_active_interrupt' };
    }
    const lt = session.lead_terminal;
    const intent = lt.active_interrupt;
    if (intent.status !== 'sent' && intent.status !== 'persisted') {
      return { settled: false, reason: `interrupt_status_${intent.status}` };
    }

    const kind = providerEvidence.kind;
    if (kind === 'successor_started') {
      const successorTurnId = providerEvidence.successor_receipt_turn_id || providerEvidence.successor_turn_id;
      const attributed = Boolean(providerEvidence.successor_receipt_id || providerEvidence.queued_input_id);
      if (intent.turn_id && providerEvidence.predecessor_turn_id && providerEvidence.predecessor_turn_id !== intent.turn_id) {
        return { settled: false, reason: 'predecessor_turn_mismatch' };
      }
      if (!intent.turn_id && intent.pending_input_id && providerEvidence.predecessor_pending_input_id && providerEvidence.predecessor_pending_input_id !== intent.pending_input_id) {
        return { settled: false, reason: 'predecessor_pending_mismatch' };
      }
      if (!successorTurnId || successorTurnId === intent.turn_id || !attributed) {
        return { settled: false, reason: 'unattributed_successor' };
      }
      intent.status = 'settled';
      intent.outcome = 'interrupted_by_successor';
      intent.settled_at = now();
      await persistSessions();
      return {
        settled: true,
        outcome: 'interrupted_by_successor',
        closed_turn_id: intent.turn_id,
        active_successor_turn_id: successorTurnId,
      };
    }

    if (kind === 'provider_interrupted' || kind === 'provider_completed' || kind === 'idle_confirmed') {
      const evTurnId = providerEvidence.receipt_turn_id || providerEvidence.turn_id || null;
      if (intent.turn_id) {
        if (!evTurnId || evTurnId !== intent.turn_id) {
          return { settled: false, reason: 'turn_id_mismatch' };
        }
      } else if (intent.pending_input_id && providerEvidence.pending_input_id && providerEvidence.pending_input_id !== intent.pending_input_id) {
        return { settled: false, reason: 'pending_input_mismatch' };
      }
      if (providerEvidence.intervening_newer_run) {
        return { settled: false, reason: 'intervening_newer_run' };
      }
      intent.status = 'settled';
      intent.outcome = kind === 'provider_completed' ? 'completed' : 'interrupted';
      intent.settled_at = now();
      await persistSessions();
      return {
        settled: true,
        outcome: intent.outcome,
        closed_turn_id: intent.turn_id,
      };
    }

    return { settled: false, reason: 'unknown_evidence' };
  }

  /**
   * Reconcile interruption evidence supplied by T1/T3.
   * Caller must NOT hold withSessionLock or withHookLock.
   */
  async function reconcileInterruption(name, providerEvidence = {}) {
    return withSessionLock(name, () => withHookLock(name, async () => {
      const session = getSession(name);
      return reconcileInterruptionLocked(session, providerEvidence);
    }));
  }

  function checkComposerForPasteLocked(session, pane, adapter) {
    if (!session) return { ok: false, reason: 'session_not_found' };
    if (typeof pane !== 'string') return { ok: false, reason: 'pane_unavailable' };
    const lt = ensureLeadTerminal(session);
    const evidence = observeEvidence(session, pane, adapter || getAdapter(session.cli));
    if (lt.active_prompt || evidence.focus === 'prompt' || evidence.prompt?.recognized) {
      return { ok: false, reason: 'prompt_open' };
    }
    if (evidence.focus === 'modal') return { ok: false, reason: 'modal_obscured' };
    if (evidence.focus !== 'composer' || !evidence.composer?.found || !evidence.composer?.focused) {
      return { ok: false, reason: 'focus_unconfirmed' };
    }
    if (evidence.composer.empty !== true) return { ok: false, reason: 'composer_not_empty' };
    return { ok: true };
  }

  async function checkComposerForPaste(name) {
    return withSessionLock(name, () => withHookLock(name, async () => {
      const session = getSession(name);
      if (!session) return { ok: false, reason: 'session_not_found' };
      const pane = safePane(name);
      if (pane === null) return { ok: false, reason: 'pane_unavailable' };
      return checkComposerForPasteLocked(session, pane, getAdapter(session.cli));
    }));
  }

  function checkComposerForEnterLocked(session, pane, adapter, { expectedDraftDigest = null, allowPasteIndicator = false } = {}) {
    if (!session) return { ok: false, reason: 'session_not_found' };
    if (typeof pane !== 'string') return { ok: false, reason: 'pane_unavailable' };
    const lt = ensureLeadTerminal(session);
    const evidence = observeEvidence(session, pane, adapter || getAdapter(session.cli));
    if (lt.active_prompt || evidence.focus === 'prompt' || evidence.prompt?.recognized) {
      return { ok: false, reason: 'prompt_open' };
    }
    if (evidence.focus === 'modal') return { ok: false, reason: 'modal_obscured' };
    if (evidence.focus !== 'composer' || !evidence.composer?.found || !evidence.composer?.focused) {
      return { ok: false, reason: 'focus_unconfirmed' };
    }
    if (allowPasteIndicator && (evidence.composer.paste_indicator || evidence.composer.empty === false)) {
      return { ok: true };
    }
    if (expectedDraftDigest && evidence.composer.draft_digest === expectedDraftDigest) {
      return { ok: true };
    }
    return { ok: false, reason: 'draft_unverified' };
  }

  async function checkComposerForEnter(name, opts = {}) {
    return withSessionLock(name, () => withHookLock(name, async () => {
      const session = getSession(name);
      if (!session) return { ok: false, reason: 'session_not_found' };
      const pane = safePane(name);
      if (pane === null) return { ok: false, reason: 'pane_unavailable' };
      return checkComposerForEnterLocked(session, pane, getAdapter(session.cli), opts);
    }));
  }

  async function setOwnedDraftLocked(session, { receipt_id, draft_text = null, draft_digest = null, possible_enter = false, paste_record = undefined }) {
    if (!session) return;
    const lt = ensureLeadTerminal(session);
    const sameReceipt = lt.owned_draft?.receipt_id === receipt_id;
    const resolvedPasteRecord = paste_record !== undefined
      ? paste_record
      : (sameReceipt ? (lt.owned_draft.paste_record ?? null) : null);
    const resolvedDraftText = draft_text !== null
      ? draft_text
      : (sameReceipt ? (lt.owned_draft.draft_text ?? null) : null);
    lt.owned_draft = {
      receipt_id,
      draft_digest: draft_digest || (resolvedDraftText !== null ? sha256(resolvedDraftText) : null),
      ...(resolvedDraftText !== null ? { draft_text: resolvedDraftText } : {}),
      pane_generation: session.pane_generation || 1,
      possible_enter: Boolean(possible_enter),
      ...(resolvedPasteRecord ? { paste_record: resolvedPasteRecord } : {}),
      at: now(),
    };
    await persistSessions();
  }

  async function setOwnedDraft(name, draft) {
    return withHookLock(name, async () => {
      const session = getSession(name);
      await setOwnedDraftLocked(session, draft);
    });
  }

  async function clearOwnedDraftLocked(session, receiptId = null) {
    if (!session?.lead_terminal?.owned_draft) return;
    if (receiptId && session.lead_terminal.owned_draft.receipt_id !== receiptId) return;
    session.lead_terminal.owned_draft = null;
    await persistSessions();
  }

  async function clearOwnedDraft(name, receiptId = null) {
    return withHookLock(name, async () => {
      const session = getSession(name);
      await clearOwnedDraftLocked(session, receiptId);
    });
  }

  async function setClaudeRecallGuardLocked(session, { receipt_id, turn_id = null, state = 'possible_enter' }) {
    if (!session) return;
    const lt = ensureLeadTerminal(session);
    const isProtected = state === 'possible_enter' || state === 'queued_in_provider';
    lt.recall_guard = {
      receipt_id,
      turn_id,
      state,
      protected: isProtected,
      updated_at: now(),
    };
    await persistSessions();
  }

  async function setClaudeRecallGuard(name, guard) {
    return withHookLock(name, async () => {
      const session = getSession(name);
      await setClaudeRecallGuardLocked(session, guard);
    });
  }

  async function reconcileStartup() {
    const sessions = getSessions();
    for (const session of sessions) {
      if (!isSessionEnrolled(session, deps.isEnrolled)) continue;
      if (session.status === 'ready' && !session.end_reason) {
        await observePane(session.name, { waitRelay: false });
      }
      if (session.lead_terminal?.pending_events?.some(e => !e.relayed)) {
        await relayPendingEvents(session.name);
      }
    }
  }

  return {
    observePane,
    observePaneLocked,
    relayPendingEvents,
    scheduleRelay,
    onUnscopedPromptNotification,
    onUnscopedPromptNotificationLocked,
    clearPromptIfOwned,
    clearPromptIfOwnedLocked,
    handleKey,
    handleKeyLocked,
    reconcileInterruption,
    reconcileInterruptionLocked,
    checkComposerForPaste,
    checkComposerForPasteLocked,
    checkComposerForEnter,
    checkComposerForEnterLocked,
    setOwnedDraft,
    setOwnedDraftLocked,
    clearOwnedDraft,
    clearOwnedDraftLocked,
    setClaudeRecallGuard,
    setClaudeRecallGuardLocked,
    reconcileStartup,
    getPublicMetadata,
  };
}

module.exports = {
  PRIVATE_TERMINAL_FIELDS,
  SAFE_NAVIGATION_KEYS,
  sha256,
  ensureLeadTerminal,
  isSessionEnrolled,
  getPublicMetadata,
  defaultObservePane,
  createLeadTerminalController,
};
