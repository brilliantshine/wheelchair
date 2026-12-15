'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const connectors = require('../../connectors');
const { createHarness } = require('./harness');

const PROVIDERS = {
  claude: { key: 'claude', cli: 'claude', provider: 'claude', accountId: 'default-claude', label: 'claude' },
  gpt: { key: 'gpt', cli: 'codex', provider: 'gpt', accountId: 'default-gpt', label: 'gpt (codex)' },
  agy: { key: 'agy', cli: 'agy', provider: 'gemini', accountId: 'default-gemini', label: 'agy' },
  kimi: { key: 'kimi', cli: 'kimi', provider: 'kimi', accountId: 'default-kimi', label: 'kimi' },
};

const UNPROTECTED = {
  held_back: { worker: false, reviewer: true, verifier: true, mapper: true },
  margin: 0,
  leave: 0,
  other_agents: { lead: 'standard', 'sub-lead': 'light' },
};

const AGY_SURVEY_RE = /How's the CLI experience so far\?|Help us improve:.*\[0\]\s*Skip/i;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const nonce = tag => `DELIV-${tag}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

function readSessionsJson(machineStateDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(machineStateDir, 'sessions.json'), 'utf8'));
  } catch {
    return {};
  }
}

function readTranscriptTurns(h, meta, threadId, sessionName) {
  const stored = readSessionsJson(h.paths.machineState)[sessionName];
  const file = stored?.source_transcript;
  if (!file || !fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file, 'utf8');
  if (!raw.trim()) return [];
  const turns = [];
  connectors.hub(meta.cli).parseChat(raw, {
    id: threadId,
    sessions: [],
    collectTurn: turn => turns.push(turn),
  }, sessionName);
  return turns;
}

function observePane(h, meta, sessionName) {
  const cap = h.tmux('capture-pane', '-pt', sessionName);
  const pane = cap.status === 0 ? cap.stdout : '';
  const sessionObj = readSessionsJson(h.paths.machineState)[sessionName] || { name: sessionName, cli: meta.cli };
  let obs = null;
  try {
    const mod = connectors.machine(meta.cli);
    if (typeof mod.observeTerminalState === 'function') {
      obs = mod.observeTerminalState(sessionObj, pane);
    }
  } catch {}
  return { pane, obs, sessionObj };
}

function readMessageStartState(machineStateDir, sessionInstance) {
  const dir = path.join(machineStateDir, 'message-start');
  let files;
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return []; }
  const records = [];
  for (const file of files) {
    try {
      const rec = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (!sessionInstance || rec?.instance === sessionInstance) records.push(rec);
    } catch {}
  }
  return records;
}

function collectVerdicts(machineStateDir, sessionInstance) {
  const out = [];
  for (const rec of readMessageStartState(machineStateDir, sessionInstance)) {
    for (const bucket of [rec?.data?.chains, rec?.data?.retired]) {
      if (!bucket || typeof bucket !== 'object') continue;
      for (const chain of Object.values(bucket)) {
        for (const attempt of Object.values(chain?.attempts || {})) {
          for (const v of attempt?.verdicts || []) {
            out.push({
              key: v.delivery_id || `${chain.id}:${attempt.id}:${v.state}:${v.reason || ''}`,
              state: v.state || null,
              reason: v.reason || null,
            });
          }
        }
      }
    }
  }
  return out;
}

function collectPastedAttemptIds(machineStateDir, sessionInstance) {
  const ids = new Set();
  for (const rec of readMessageStartState(machineStateDir, sessionInstance)) {
    for (const chain of Object.values(rec?.data?.chains || {})) {
      for (const attempt of Object.values(chain?.attempts || {})) {
        if (attempt?.paste_record?.pasted_at || attempt?.pasted_at || (attempt?.no_keys === false && attempt?.state === 'watching')) {
          ids.add(`${chain.id}:${attempt.id}`);
        }
      }
    }
  }
  return ids;
}

function collectLeadPasteIds(machineStateDir, sessionName) {
  const ids = new Set();
  const s = readSessionsJson(machineStateDir)[sessionName];
  for (const [id, rec] of Object.entries(s?.lead_input?.receipts || {})) {
    if (rec && (rec.paste_possible || rec.paste_record || rec.disposition === 'buffered')) ids.add(id);
  }
  return ids;
}

function hasNewPastedState(machineStateDir, sessionName, sessionInstance, priorAttempts, priorLeadReceipts) {
  for (const id of collectPastedAttemptIds(machineStateDir, sessionInstance)) {
    if (!priorAttempts.has(id)) return true;
  }
  for (const id of collectLeadPasteIds(machineStateDir, sessionName)) {
    if (!priorLeadReceipts.has(id)) return true;
  }
  return false;
}

function codexComposerHasTrailingBlankLine(pane) {
  if (typeof pane !== 'string') return false;
  const lines = pane.split('\n');
  const promptIdx = lines.findLastIndex(l => /^\s*›/.test(l));
  if (promptIdx < 0) return false;
  const after = lines.slice(promptIdx + 1);
  const footerIdx = after.findIndex(l => /\?\s+for shortcuts|GPT-|context left/i.test(l));
  const body = footerIdx >= 0 ? after.slice(0, footerIdx) : after.slice(0, 4);
  return body.length >= 2 && body[0].trim() === '' && body.slice(1).some(l => l.trim() === '');
}

function scanSpoolForDraftMismatch(machineStateDir, seenFiles) {
  const spoolDir = path.join(machineStateDir, 'spool');
  let entries;
  try { entries = fs.readdirSync(spoolDir, { withFileTypes: true }); } catch { return false; }
  let found = false;
  for (const entry of entries) {
    const full = path.join(spoolDir, entry.name);
    if (entry.isDirectory()) {
      let sub;
      try { sub = fs.readdirSync(full); } catch { continue; }
      for (const name of sub) {
        const p = path.join(full, name);
        if (seenFiles.has(p)) continue;
        seenFiles.add(p);
        try {
          if (/draft_mismatch/.test(fs.readFileSync(p, 'utf8'))) found = true;
        } catch {}
      }
    } else if (!seenFiles.has(full)) {
      seenFiles.add(full);
      try {
        if (/draft_mismatch/.test(fs.readFileSync(full, 'utf8'))) found = true;
      } catch {}
    }
  }
  return found;
}

async function postMachineCard(h, payload) {
  const url = `http://127.0.0.1:${h.ports.hub}/wheelchair/api/machine/cards`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-wheelchair-machine-secret': 'harness-machine-secret',
    },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`POST /api/machine/cards: ${response.status} ${text}`);
  try { return JSON.parse(text); } catch { return text; }
}

async function runDelivery(selectedProviders, options = {}) {
  const providerList = [...selectedProviders].map(key => {
    const meta = PROVIDERS[key];
    if (!meta) throw new Error(`unknown delivery provider: ${key}`);
    return meta;
  });

  const rows = [];
  const notExercised = [
    'Machine crash between paste and Enter',
    'Raw `tmux attach` typing',
    'Missing Antigravity Stop',
    'Provider-queued timeout',
    'Hub restart mid-chain',
  ];
  const notes = [];
  let h;

  try {
    h = await createHarness({ mode: 'live', recordEvents: true, hubSettings: UNPROTECTED });
    const status = await h.callMachine('/v1/status');
    const getThread = async id => (await h.callHub('/api/threads')).threads.find(t => t.id === id);
    const getSession = async (id, name) => (await getThread(id))?.sessions?.find(s => s.name === name);

    const alertCardsFor = async (threadId, sessionName, sinceIds) => {
      const t = await getThread(threadId);
      if (!t) return [];
      return (t.cards || []).filter(c =>
        !sinceIds.has(c.id) &&
        (c.session === sessionName || (c.reason === 'queue_stalled' && !c.session)) &&
        ['prompt_stuck', 'message_start_failed', 'queue_stalled'].includes(c.reason)
      );
    };

    const waitReady = async (meta, threadId, sessionName, timeoutMs = 120000) => {
      await h.waitFor(async () => {
        const s = await getSession(threadId, sessionName);
        if (!s || !s.live) return false;
        if (s.status === 'waiting') throw new Error(`held by hub: ${s.waiting_reason}`);
        if (s.status !== 'ready') return false;
        if ((s.queue || []).length > 0) return false;
        if (s.turn_ended !== true) return false;
        const { obs } = observePane(h, meta, sessionName);
        return !obs?.run?.active ? s : false;
      }, timeoutMs);
    };

    const waitTurnsAndIdle = async ({ meta, threadId, sessionName, turnsBefore, expectedNew, eventsBefore, timeoutMs = 180000 }) => {
      const targetCount = turnsBefore + expectedNew;
      await h.waitFor(async () => {
        const turns = readTranscriptTurns(h, meta, threadId, sessionName);
        if (turns.length < targetCount) return false;
        const s = await getSession(threadId, sessionName);
        if (!s || (s.queue || []).length > 0) return false;
        const endedCount = h.events.slice(eventsBefore).filter(e => e.session === sessionName && e.type === 'turn-ended').length;
        return (endedCount >= expectedNew || s.turn_ended === true) ? turns : false;
      }, timeoutMs);

      // Require continuous idle (turn ended + queue empty + pane not working) for >= 5 s to catch late duplicate turns.
      let idleSince = null;
      await h.waitFor(async () => {
        const s = await getSession(threadId, sessionName);
        const { obs } = observePane(h, meta, sessionName);
        const idleNow = Boolean(s && s.live && s.turn_ended === true && (s.queue || []).length === 0 && !obs?.run?.active);
        if (!idleNow) {
          idleSince = null;
          return false;
        }
        if (idleSince === null) idleSince = Date.now();
        return Date.now() - idleSince >= 5000;
      }, 60000);

      return readTranscriptTurns(h, meta, threadId, sessionName);
    };

    const sendToSession = async (sender, threadId, sessionName, text) => {
      if (!sender) {
        await h.callHub(`/api/threads/${encodeURIComponent(threadId)}/messages`, 'POST', { text });
      } else {
        await postMachineCard(h, {
          kind: 'message',
          thread_id: threadId,
          session: sender,
          delivery_id: crypto.randomUUID(),
          to: sessionName,
          text,
        });
      }
    };

    let attemptCounter = 0;
    let sharedSublead = null; // { threadId, sessionName, providerKey }

    const runRoleCases = async ({ meta, role, threadId, sessionName, sender }) => {
      const seenSpoolFiles = new Set();
      scanSpoolForDraftMismatch(h.paths.machineState, seenSpoolFiles);

      const runCase = async (caseId, fn) => {
        const turnsBefore = readTranscriptTurns(h, meta, threadId, sessionName);
        const eventsBefore = h.events.length;
        const sessionInstance = readSessionsJson(h.paths.machineState)[sessionName]?.session_instance || null;
        const verdictsBefore = new Set(collectVerdicts(h.paths.machineState, sessionInstance).map(v => v.key));
        const tBefore = await getThread(threadId);
        const alertIdsBefore = new Set((tBefore?.cards || []).map(c => c.id));

        let keysSent = 0;
        const keyCounter = {
          sendTmuxKeys: (target, ...keys) => {
            const res = h.tmux('send-keys', '-t', target, ...keys);
            keysSent += keys.length;
            assert.equal(res.status, 0, res.stderr || 'tmux send-keys failed');
            return res;
          },
          sendTypingBatch: async (targetSession, payload) => {
            const entries = payload.entries || [];
            keysSent += entries.length;
            return h.callHub(`/api/sessions/${encodeURIComponent(targetSession)}/typing`, 'POST', { op: 'batch', ...payload });
          },
        };

        let turnsStarted = 0;
        let detailParts = [];
        let ok = false;
        let surveySeen = false;
        const checkSurvey = pane => {
          if (meta.key === 'agy' && !surveySeen && AGY_SURVEY_RE.test(pane)) {
            surveySeen = true;
            detailParts.push('agy feedback survey seen on pane');
          }
        };

        try {
          const res = await fn({ turnsBefore, eventsBefore, keyCounter, checkSurvey });
          turnsStarted = res.turnsStarted ?? 0;
          if (res.detail) detailParts.push(res.detail);
          ok = res.ok !== false;
          if (res.notExercised) {
            notExercised.push(`${meta.label} ${role} ${caseId}: ${res.notExercised}`);
          } else if (ok) {
            if (caseId === '(f) takeover Enter') {
              assert.equal(keysSent, 1, `expected exactly 1 key sent in (f), got ${keysSent}`);
            } else {
              assert.equal(keysSent, 0, `expected 0 keys sent, got ${keysSent}`);
            }
          }
        } catch (err) {
          ok = false;
          detailParts.push(err.message);
          const currentTurns = readTranscriptTurns(h, meta, threadId, sessionName);
          turnsStarted = Math.max(0, currentTurns.length - turnsBefore.length);
        }

        checkSurvey(observePane(h, meta, sessionName).pane);

        const instAfter = readSessionsJson(h.paths.machineState)[sessionName]?.session_instance || sessionInstance;
        const newVerdicts = collectVerdicts(h.paths.machineState, instAfter).filter(v => !verdictsBefore.has(v.key));
        const verdictReasons = [...new Set(newVerdicts.map(v => v.reason).filter(Boolean))];
        const eventDraftMismatch = h.events.slice(eventsBefore).some(e => e.type === 'message-start-verdict' && e.reason === 'draft_mismatch');
        const spoolDraftMismatch = scanSpoolForDraftMismatch(h.paths.machineState, seenSpoolFiles);
        const stateDraftMismatch = verdictReasons.includes('draft_mismatch');
        const alerts = await alertCardsFor(threadId, sessionName, alertIdsBefore);
        const alertList = [
          ...((eventDraftMismatch || spoolDraftMismatch || stateDraftMismatch) ? ['draft_mismatch'] : []),
          ...alerts.map(a => a.reason),
        ];
        if (verdictReasons.length) detailParts.push(`verdict reasons: ${verdictReasons.join(', ')}`);
        if (alertList.length > 0) ok = false;

        rows.push({
          provider: meta.label,
          role,
          caseId,
          turnsStarted,
          keysSent,
          alerts: alertList.length ? alertList.join(', ') : 'none',
          ok,
          detail: detailParts.join('; '),
        });
      };

      // Case (a): short line (+ Codex row 3 observation)
      await runCase('(a) short line', async ({ turnsBefore, eventsBefore, checkSurvey }) => {
        const tok = nonce('A');
        await sendToSession(sender, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);

        let codexObs = null;
        if (meta.key === 'gpt') {
          let landed = false;
          let landedAt = 0;
          let becameEmpty = false;
          let turnStarted = false;
          let stayedWithNewline = false;
          const deadline = Date.now() + 25000;
          while (Date.now() < deadline) {
            const { pane, obs } = observePane(h, meta, sessionName);
            const turnsNow = readTranscriptTurns(h, meta, threadId, sessionName).length;
            if (!landed && (obs?.composer?.paste_indicator || (obs?.composer && !obs.composer.empty) || pane.includes(tok))) {
              landed = true;
              landedAt = Date.now();
            }
            if (landed) {
              if (turnsNow > turnsBefore.length || obs?.run?.active) turnStarted = true;
              if (obs?.composer?.empty) becameEmpty = true;
              if (obs?.composer && !obs.composer.empty && !obs?.run?.active && codexComposerHasTrailingBlankLine(pane)) {
                stayedWithNewline = true;
              }
              if (becameEmpty && turnStarted) break;
              if (Date.now() - landedAt >= 10000) break;
            }
            await sleep(100);
          }
          codexObs = `Codex (${role}) (a): landed=${landed}, boxBecameEmpty=${becameEmpty}, turnStarted=${turnStarted}, stayedInBoxWithNewline=${stayedWithNewline} (Check Once Built row 3)`;
          notes.push(codexObs);
        }

        const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore });
        checkSurvey(observePane(h, meta, sessionName).pane);
        const added = turnsAfter.slice(turnsBefore.length);
        assert.equal(added.length, 1, `expected 1 turn, got ${added.length}`);
        assert(added[0].human.includes(tok), 'turn prompt missing token');
        return { turnsStarted: added.length, detail: codexObs || '' };
      });

      // Case (b): multiline + soft-wrap
      await runCase('(b) multiline+wrap', async ({ turnsBefore, eventsBefore, checkSurvey }) => {
        const tok = nonce('B');
        const longLine = `Line one (${tok}): ` + 'alpha '.repeat(40).trim();
        const msg = `${longLine}\nLine two: reply with the single word ${tok} and nothing else.`;
        await sendToSession(sender, threadId, sessionName, msg);
        const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore });
        checkSurvey(observePane(h, meta, sessionName).pane);
        const added = turnsAfter.slice(turnsBefore.length);
        assert.equal(added.length, 1, `expected 1 turn, got ${added.length}`);
        assert(added[0].human.includes(tok), 'turn prompt missing token');
        return { turnsStarted: added.length };
      });

      // Case (c): narrow pane causing ellipsis / paste chip
      await runCase('(c) narrow pane', async ({ turnsBefore, eventsBefore, checkSurvey }) => {
        const tok = nonce('C');
        const origOut = h.tmux('display-message', '-p', '-t', sessionName, '#{window_width} #{window_height}').stdout.trim();
        const [origW, origH] = /^\d+\s+\d+$/.test(origOut) ? origOut.split(/\s+/) : ['200', '50'];
        h.tmux('resize-window', '-t', sessionName, '-x', '30', '-y', '20');
        try {
          const msg = [
            `Line 1 ${tok}`,
            `Line 2 ${'x'.repeat(80)}`,
            'Line 3',
            'Line 4',
            'Line 5',
            `Reply with the single word ${tok} and nothing else.`,
          ].join('\n');
          await sendToSession(sender, threadId, sessionName, msg);
          const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore });
          checkSurvey(observePane(h, meta, sessionName).pane);
          const added = turnsAfter.slice(turnsBefore.length);
          assert.equal(added.length, 1, `expected 1 turn, got ${added.length}`);
          assert(added[0].human.includes(tok), 'turn prompt missing token');
          return { turnsStarted: added.length };
        } finally {
          h.tmux('resize-window', '-t', sessionName, '-x', origW, '-y', origH);
        }
      });

      // Case (d): 3 messages queued while agent is busy (assert busy on queue, count primer + 3 = 4 turns)
      await runCase('(d) 3 queued busy', async ({ turnsBefore, eventsBefore, checkSurvey }) => {
        const busyTok = nonce('D0');
        await sendToSession(sender, threadId, sessionName, `List the first 15 prime numbers with one sentence about each, then end with ${busyTok}.`);
        await h.waitFor(async () => {
          const turns = readTranscriptTurns(h, meta, threadId, sessionName);
          if (turns.length <= turnsBefore.length) return false;
          const s = await getSession(threadId, sessionName);
          const { obs } = observePane(h, meta, sessionName);
          return Boolean(obs?.run?.active || s?.turn_ended === false);
        }, 60000);

        const toks = [nonce('D1'), nonce('D2'), nonce('D3')];
        for (const tok of toks) {
          const s = await getSession(threadId, sessionName);
          const { obs } = observePane(h, meta, sessionName);
          assert(obs?.run?.active || s?.turn_ended === false, 'agent was not busy when queuing message');
          await sendToSession(sender, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);
        }

        const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 4, eventsBefore, timeoutMs: 240000 });
        checkSurvey(observePane(h, meta, sessionName).pane);
        const added = turnsAfter.slice(turnsBefore.length);
        assert.equal(added.length, 4, `expected 4 turns (1 primer + 3 queued), got ${added.length}`);
        assert(added[0].human.includes(busyTok), 'primer turn missing token');
        for (let i = 0; i < 3; i++) {
          assert(added[i + 1].human.includes(toks[i]), `queued turn ${i + 1} out of order (expected ${toks[i]})`);
        }
        return { turnsStarted: added.length };
      });

      // Case (e): Antigravity only — message queued right as Stop arrives with pane still busy
      if (meta.key === 'agy') {
        await runCase('(e) agy stop race', async ({ turnsBefore, eventsBefore, checkSurvey }) => {
          const busyTok = nonce('E0');
          await sendToSession(sender, threadId, sessionName, `List 15 prime numbers with a short note each, then end with ${busyTok}.`);
          await h.waitFor(() => readTranscriptTurns(h, meta, threadId, sessionName).length > turnsBefore.length, 60000);
          const afterPrimerStart = readTranscriptTurns(h, meta, threadId, sessionName).length;
          const stopEv = await h.waitFor(() => h.events.slice(eventsBefore).find(e => e.session === sessionName && e.type === 'turn-ended'), 120000);
          const stopAt = stopEv.received_at || Date.now();

          const { pane: paneAtStop, obs: obsAtStop } = observePane(h, meta, sessionName);
          checkSurvey(paneAtStop);
          if (!obsAtStop?.run?.active) {
            await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore, timeoutMs: 120000 });
            return {
              turnsStarted: 1,
              ok: true,
              notExercised: 'Stop arrived after idle',
              detail: 'not exercised: Stop arrived after idle',
            };
          }

          const tok = nonce('E1');
          const eventsAtQueue = h.events.length;
          await sendToSession(sender, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);

          // Poll transcript for the delivered turn's start and inspect pane for any Antigravity queue indicator.
          let turnStartedAt = null;
          let queueIndicatorSeen = false;
          const startDeadline = Date.now() + 120000;
          while (Date.now() < startDeadline) {
            const { pane, obs } = observePane(h, meta, sessionName);
            checkSurvey(pane);
            if (/queued/i.test(pane) || (obs?.run?.active && obs?.composer && !obs.composer.empty)) {
              queueIndicatorSeen = true;
            }
            const turnsNow = readTranscriptTurns(h, meta, threadId, sessionName);
            if (turnsNow.length >= afterPrimerStart + 1) {
              turnStartedAt = Date.now();
              break;
            }
            await sleep(100);
          }
          assert(turnStartedAt !== null, 'timed out waiting for post-Stop turn start in transcript');

          const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 2, eventsBefore: eventsAtQueue - 1, timeoutMs: 180000 });
          const added = turnsAfter.slice(afterPrimerStart);
          assert.equal(added.length, 1, `expected 1 post-Stop turn, got ${added.length}`);
          assert(added[0].human.includes(tok), 'turn prompt missing token');
          const latencyMs = turnStartedAt - stopAt;
          const detail = `Stop-to-turn-start ${latencyMs} ms; paneQueueIndicator=${queueIndicatorSeen}`;
          notes.push(`Antigravity (${role}) (e): ${detail}`);
          return { turnsStarted: turnsAfter.length - turnsBefore.length, detail };
        });
      }

      // Case (f): scripted browser-terminal takeover after paste
      await runCase('(f) takeover Enter', async ({ turnsBefore, eventsBefore, keyCounter, checkSurvey }) => {
        const tok = nonce('F');
        const view = `deliv-${meta.key}-${role}`;
        const generation = 'gen-1';
        const paneInfo = await h.callHub(`/api/sessions/${encodeURIComponent(sessionName)}/pane?typing_view=${view}&typing_generation=${generation}`);
        const typing = paneInfo.typing;
        assert(typing && typing.session_instance, 'pane typing metadata missing');

        const priorAttempts = collectPastedAttemptIds(h.paths.machineState, typing.session_instance);
        const priorLeadReceipts = collectLeadPasteIds(h.paths.machineState, sessionName);
        // Do not await sendToSession before watching for paste: enrolled lead submits stay open
        // through settled + paste + pasteLanded + Enter, so awaiting first would miss the post-paste window.
        const sendPromise = sendToSession(sender, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);

        // Poll machine state in-process every 5 ms (no tmux subprocess in the hot loop) so we catch
        // paste_possible / no_keys=false as soon as paste starts, let paste-buffer finish (~50 ms),
        // and acquire the typing lease before pasteLanded's 150 ms stability window finishes.
        const pasteDeadline = Date.now() + 30000;
        let pasted = false;
        while (Date.now() < pasteDeadline) {
          if (hasNewPastedState(h.paths.machineState, sessionName, typing.session_instance, priorAttempts, priorLeadReceipts)) {
            pasted = true;
            break;
          }
          await sleep(5);
        }
        assert(pasted, 'Timed out waiting for paste in machine state');
        await sleep(50);

        const acq = await h.callHub(`/api/sessions/${encodeURIComponent(sessionName)}/typing`, 'POST', {
          op: 'acquire',
          session_instance: typing.session_instance,
          pane_generation: typing.pane_generation,
          epoch: typing.epoch,
          revision: typing.revision,
          view,
          generation,
        });
        assert(acq.ok && acq.typing, 'typing acquire failed');
        await sendPromise.catch(() => {});

        let leaseState = acq.typing;
        let leaseHeld = true;
        try {
          // Hold the lease for >= 15 s (longer than settle 1.5 s, paste-land 3 s, and Enter-continuation timings).
          await sleep(15500);
          const midTurns = readTranscriptTurns(h, meta, threadId, sessionName);
          assert.equal(midTurns.length, turnsBefore.length, 'Wheelchair started turn while typing lease was held');

          const batch = await keyCounter.sendTypingBatch(sessionName, {
            session_instance: leaseState.session_instance,
            pane_generation: leaseState.pane_generation,
            epoch: leaseState.epoch,
            revision: leaseState.revision,
            view,
            generation,
            seq: 1,
            entries: [{ key: 'Enter' }],
          });
          assert(batch.ok && batch.typing, 'typing batch Enter failed');
          leaseState = batch.typing;
          // Give the CLI a brief moment to flush the submitted turn to its transcript before releasing
          // the takeover lease so queueRetry does not flash a transient takeover_ended card.
          const flushDeadline = Date.now() + 5000;
          while (Date.now() < flushDeadline) {
            if (readTranscriptTurns(h, meta, threadId, sessionName).length > turnsBefore.length) break;
            await sleep(100);
          }
        } finally {
          if (leaseHeld) {
            await h.callHub(`/api/sessions/${encodeURIComponent(sessionName)}/typing`, 'POST', {
              op: 'release',
              session_instance: leaseState.session_instance,
              pane_generation: leaseState.pane_generation,
              epoch: leaseState.epoch,
              revision: leaseState.revision,
              view,
              generation,
            }).catch(() => {});
          }
        }

        const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore, timeoutMs: 120000 });
        checkSurvey(observePane(h, meta, sessionName).pane);
        const added = turnsAfter.slice(turnsBefore.length);
        assert.equal(added.length, 1, `expected 1 turn after takeover Enter, got ${added.length}`);
        assert(added[0].human.includes(tok), 'turn prompt missing token');
        return { turnsStarted: added.length };
      });
    };

    for (const meta of providerList) {
      const account = status.accounts?.find(a => a.id === meta.accountId);
      const installed = status[meta.cli]?.installed !== false;
      if (!installed || !account || !account.logged_in) {
        notExercised.push(`${meta.label} (${!installed ? 'CLI not installed' : 'CLI not signed in'})`);
        continue;
      }

      // 1. Lead role
      let leadThreadId, leadSessionName;
      try {
        await h.callHub('/api/settings/balancing', 'PUT', { lead_order: [meta.provider] });
        const created = await h.callHub('/api/threads', 'POST', {
          project: h.paths.clone,
          machine: 'harness',
          provider: meta.provider,
          cli: meta.cli,
          title: `Delivery check ${meta.key} lead`,
        });
        leadThreadId = created.id;
        const leadSession = created.sessions.find(s => s.role === 'lead');
        assert(leadSession && leadSession.cli === meta.cli, `lead CLI mismatch: expected ${meta.cli}, got ${leadSession?.cli}`);
        leadSessionName = leadSession.name;
        await waitReady(meta, leadThreadId, leadSessionName, 120000);
        await runRoleCases({ meta, role: 'lead', threadId: leadThreadId, sessionName: leadSessionName, sender: null });

        // Start one real sub-lead (for the first signed-in provider) so it is backed by a live machine session
        // and we also exercise sub-lead non-lead delivery once.
        if (!sharedSublead) {
          try {
            const startedSub = await h.agent({
              calling_session: leadSessionName,
              action: 'start',
              role: 'sub-lead',
              tier: 'light',
              attempt_id: `deliv-sublead-${meta.key}-${++attemptCounter}`,
              brief: 'Reply with READY and wait for instructions.',
            });
            const subName = startedSub.session.name;
            if (startedSub.session.status === 'waiting') throw new Error(`held by hub: ${startedSub.session.waiting_reason}`);
            const subMeta = Object.values(PROVIDERS).find(p => p.cli === startedSub.session.cli) || meta;
            await waitReady(subMeta, leadThreadId, subName, 120000);
            sharedSublead = { threadId: leadThreadId, sessionName: subName, providerKey: subMeta.key };
            await runRoleCases({ meta: subMeta, role: 'sub-lead', threadId: leadThreadId, sessionName: subName, sender: leadSessionName });
          } catch (err) {
            rows.push({ provider: meta.label, role: 'sub-lead', caseId: 'session setup', turnsStarted: 0, keysSent: 0, alerts: 'none', ok: false, detail: err.message });
          }
        }
      } catch (err) {
        rows.push({ provider: meta.label, role: 'lead', caseId: 'session setup', turnsStarted: 0, keysSent: 0, alerts: 'none', ok: false, detail: err.message });
      }

      // 2. Worker role (started by a live sub-lead so pollDead never kills the caller)
      let workerName;
      try {
        if (sharedSublead) {
          const st = await h.callHub(`/api/threads/${sharedSublead.threadId}`).catch(() => null);
          const subObj = st?.sessions?.find(s => s.name === sharedSublead.sessionName);
          if (!subObj || !subObj.live || subObj.status === 'stopped' || subObj.status === 'ended') {
            sharedSublead = null;
          }
        }
        if (!sharedSublead && leadSessionName) {
          const startedSub = await h.agent({
            calling_session: leadSessionName,
            action: 'start',
            role: 'sub-lead',
            tier: 'light',
            attempt_id: `deliv-sublead-${meta.key}-${++attemptCounter}`,
            brief: 'Reply with READY and wait for instructions.',
          });
          const subName = startedSub.session.name;
          if (startedSub.session.status === 'waiting') throw new Error(`held by hub: ${startedSub.session.waiting_reason}`);
          const subMeta = Object.values(PROVIDERS).find(p => p.cli === startedSub.session.cli) || meta;
          await waitReady(subMeta, leadThreadId, subName, 120000);
          sharedSublead = { threadId: leadThreadId, sessionName: subName, providerKey: subMeta.key };
        }
        if (!sharedSublead) throw new Error('no live sub-lead available to start worker');
        const started = await h.agent({
          calling_session: sharedSublead.sessionName,
          action: 'start',
          role: 'worker',
          provider: meta.provider,
          tier: 'light',
          attempt_id: `deliv-worker-${meta.key}-${++attemptCounter}`,
          brief: 'Reply with the single word READY and nothing else.',
        });
        workerName = started.session.name;
        if (started.session.status === 'waiting') throw new Error(`held by hub: ${started.session.waiting_reason}`);
        if (started.session.provider !== meta.provider) throw new Error(`provider mismatch: got ${started.session.provider}`);
        await waitReady(meta, sharedSublead.threadId, workerName, 120000);
        await runRoleCases({ meta, role: 'worker', threadId: sharedSublead.threadId, sessionName: workerName, sender: sharedSublead.sessionName });
      } catch (err) {
        rows.push({ provider: meta.label, role: 'worker', caseId: 'session setup', turnsStarted: 0, keysSent: 0, alerts: 'none', ok: false, detail: err.message });
      } finally {
        if (workerName) {
          await h.callMachine(`/v1/sessions/${encodeURIComponent(workerName)}`, 'DELETE').catch(() => {});
        }
      }

      if (leadSessionName && (!sharedSublead || sharedSublead.threadId !== leadThreadId)) {
        await h.callMachine(`/v1/sessions/${encodeURIComponent(leadSessionName)}`, 'DELETE').catch(() => {});
      }
    }
  } finally {
    if (h) {
      try {
        const clean = await h.teardown();
        if (!clean.privateTmuxGone || !clean.runFolderGone) {
          notes.push(`Cleanup warning: ${JSON.stringify(clean)}`);
        }
      } catch (err) {
        notes.push(`Cleanup error: ${err.message}`);
      }
    }
  }

  const lines = [
    '| Provider | Role | Case | Turns started | Keys sent | Alerts | Result | Detail |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map(r => `| ${r.provider} | ${r.role} | ${r.caseId} | ${r.turnsStarted} | ${r.keysSent} | ${r.alerts} | ${r.ok ? 'PASS' : 'FAIL'} | ${String(r.detail || '').replace(/\|/g, '\\|').replace(/\s+/g, ' ')} |`),
    '',
    '## Not exercised',
    ...notExercised.map(item => `- ${item}`),
  ];
  if (notes.length) {
    lines.push('', '## Observations', ...notes.map(n => `- ${n}`));
  }

  const markdown = lines.join('\n') + '\n';
  const outPath = options.outPath || path.join(process.env.TMPDIR || os.tmpdir(), `wheelchair-delivery-${Date.now()}.md`);
  fs.writeFileSync(outPath, markdown, 'utf8');
  process.stdout.write(markdown);
  console.log(`\nReport written to: ${outPath}`);

  if (rows.length === 0) {
    console.error('nothing exercised');
    return { exitCode: 1, outPath, rows };
  }
  const anyFailed = rows.some(r => !r.ok);
  return { exitCode: anyFailed ? 1 : 0, outPath, rows };
}

module.exports = { runDelivery, DELIVERY_PROVIDERS: Object.keys(PROVIDERS) };
