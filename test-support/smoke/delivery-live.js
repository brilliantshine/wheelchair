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
};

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
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  if (!response.ok) throw new Error(`POST /api/machine/cards: ${response.status} ${text}`);
  return body;
}

async function runDelivery(selectedProviders, options = {}) {
  const providerList = [...selectedProviders].map(key => {
    const meta = PROVIDERS[key];
    if (!meta) throw new Error(`unknown delivery provider: ${key}`);
    return meta;
  });

  const rows = [];
  const notSignedIn = [];
  const notes = [];
  let h;

  try {
    h = await createHarness({ mode: 'live', recordEvents: true, hubSettings: UNPROTECTED });
    const status = await h.callMachine('/v1/status');
    const getThread = async id => (await h.callHub('/api/threads')).threads.find(t => t.id === id);
    const getSession = async (id, name) => (await getThread(id))?.sessions?.find(s => s.name === name);
    const machineLog = () => h.logs()[1] || '';

    const alertCardsFor = async (threadId, sessionName, sinceIds) => {
      const t = await getThread(threadId);
      if (!t) return [];
      return (t.cards || []).filter(c =>
        c.session === sessionName &&
        ['prompt_stuck', 'message_start_failed'].includes(c.reason) &&
        !sinceIds.has(c.id)
      );
    };

    const waitReady = async (threadId, sessionName, timeoutMs = 120000) => {
      await h.waitFor(async () => {
        const s = await getSession(threadId, sessionName);
        if (!s || !s.live) return false;
        if (s.status === 'waiting') throw new Error(`held by hub: ${s.waiting_reason}`);
        if (s.status !== 'ready') return false;
        if ((s.queue || []).length > 0) return false;
        return s.turn_ended !== false ? s : false;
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
      await sleep(500);
      return readTranscriptTurns(h, meta, threadId, sessionName);
    };

    const sendToSession = async (role, threadId, sessionName, text) => {
      if (role === 'lead') {
        await h.callHub(`/api/threads/${encodeURIComponent(threadId)}/messages`, 'POST', { text });
      } else {
        await postMachineCard(h, {
          kind: 'message',
          thread_id: threadId,
          session: h.sublead,
          delivery_id: crypto.randomUUID(),
          to: sessionName,
          text,
        });
      }
    };

    let attemptCounter = 0;

    for (const meta of providerList) {
      const account = status.accounts?.find(a => a.id === meta.accountId);
      const installed = status[meta.cli]?.installed !== false;
      if (!installed || !account || !account.logged_in) {
        notSignedIn.push(`${meta.label} (${!installed ? 'CLI not installed' : 'CLI not signed in'})`);
        continue;
      }

      for (const role of ['lead', 'non-lead']) {
        let threadId, sessionName;
        try {
          if (role === 'lead') {
            const created = await h.callHub('/api/threads', 'POST', {
              project: h.paths.clone,
              machine: 'harness',
              cli: meta.cli,
              title: `Delivery check ${meta.key} lead`,
            });
            threadId = created.id;
            sessionName = created.sessions.find(s => s.role === 'lead').name;
          } else {
            threadId = h.threadId;
            const started = await h.agent({
              action: 'start',
              role: 'worker',
              provider: meta.provider,
              tier: 'light',
              attempt_id: `deliv-${meta.key}-${++attemptCounter}`,
              brief: `Reply with the single word READY and nothing else.`,
            });
            sessionName = started.session.name;
            if (started.session.status === 'waiting') throw new Error(`held by hub: ${started.session.waiting_reason}`);
            if (started.session.provider !== meta.provider) throw new Error(`provider mismatch: got ${started.session.provider}`);
          }

          await waitReady(threadId, sessionName, 120000);

          const runCase = async (caseId, fn) => {
            const turnsBefore = readTranscriptTurns(h, meta, threadId, sessionName);
            const eventsBefore = h.events.length;
            const logBefore = machineLog().length;
            const tBefore = await getThread(threadId);
            const alertIdsBefore = new Set((tBefore?.cards || []).map(c => c.id));
            let keysSent = 0;
            let turnsStarted = 0;
            let detail = '';
            let ok = false;
            try {
              const res = await fn({ turnsBefore, eventsBefore });
              keysSent = res.keysSent || 0;
              turnsStarted = res.turnsStarted ?? 0;
              detail = res.detail || '';
              ok = res.ok !== false;
            } catch (err) {
              ok = false;
              detail = err.message;
              const currentTurns = readTranscriptTurns(h, meta, threadId, sessionName);
              turnsStarted = Math.max(0, currentTurns.length - turnsBefore.length);
            }
            const logDelta = machineLog().slice(logBefore);
            const draftMismatch = /draft_mismatch/.test(logDelta);
            const alerts = await alertCardsFor(threadId, sessionName, alertIdsBefore);
            const alertList = [
              ...(draftMismatch ? ['draft_mismatch'] : []),
              ...alerts.map(a => a.reason),
            ];
            if (alertList.length > 0) ok = false;
            rows.push({
              provider: meta.label,
              role,
              caseId,
              turnsStarted,
              keysSent,
              alerts: alertList.length ? alertList.join(', ') : 'none',
              ok,
              detail,
            });
          };

          // Case (a): short line
          await runCase('(a) short line', async ({ turnsBefore, eventsBefore }) => {
            const tok = nonce('A');
            await sendToSession(role, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);
            const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore });
            const added = turnsAfter.slice(turnsBefore.length);
            assert.equal(added.length, 1, `expected 1 turn, got ${added.length}`);
            assert(added[0].human.includes(tok), 'turn prompt missing token');
            if (meta.key === 'gpt') {
              const pane = h.tmux('capture-pane', '-pt', sessionName).stdout;
              const boxEmpty = !pane.includes(tok);
              notes.push(`Codex (${role}) (a): turn started, box empty=${boxEmpty} (Check Once Built row 3)`);
            }
            return { turnsStarted: added.length, keysSent: 0 };
          });

          // Case (b): multiline + soft-wrap
          await runCase('(b) multiline+wrap', async ({ turnsBefore, eventsBefore }) => {
            const tok = nonce('B');
            const longLine = `Line one (${tok}): ` + 'alpha '.repeat(40).trim();
            const msg = `${longLine}\nLine two: reply with the single word ${tok} and nothing else.`;
            await sendToSession(role, threadId, sessionName, msg);
            const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore });
            const added = turnsAfter.slice(turnsBefore.length);
            assert.equal(added.length, 1, `expected 1 turn, got ${added.length}`);
            assert(added[0].human.includes(tok), 'turn prompt missing token');
            return { turnsStarted: added.length, keysSent: 0 };
          });

          // Case (c): narrow pane causing ellipsis / paste chip
          await runCase('(c) narrow pane', async ({ turnsBefore, eventsBefore }) => {
            const tok = nonce('C');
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
              await sendToSession(role, threadId, sessionName, msg);
              const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore });
              const added = turnsAfter.slice(turnsBefore.length);
              assert.equal(added.length, 1, `expected 1 turn, got ${added.length}`);
              assert(added[0].human.includes(tok), 'turn prompt missing token');
              return { turnsStarted: added.length, keysSent: 0 };
            } finally {
              h.tmux('resize-window', '-t', sessionName, '-x', '200', '-y', '50');
            }
          });

          // Case (d): 3 messages queued while agent is busy
          await runCase('(d) 3 queued busy', async ({ turnsBefore, eventsBefore }) => {
            const busyTok = nonce('D0');
            await sendToSession(role, threadId, sessionName, `List the first 15 prime numbers with one sentence about each, then end with ${busyTok}.`);
            // Wait for the primer turn to start in the transcript before queuing the 3 messages.
            await h.waitFor(() => readTranscriptTurns(h, meta, threadId, sessionName).length > turnsBefore.length, 60000);
            const afterPrimerStart = readTranscriptTurns(h, meta, threadId, sessionName).length;
            const primerEvents = h.events.length;
            const toks = [nonce('D1'), nonce('D2'), nonce('D3')];
            for (const tok of toks) {
              await sendToSession(role, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);
            }
            const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: afterPrimerStart, expectedNew: 3, eventsBefore: primerEvents, timeoutMs: 240000 });
            const added = turnsAfter.slice(afterPrimerStart);
            assert.equal(added.length, 3, `expected 3 queued turns, got ${added.length}`);
            for (let i = 0; i < 3; i++) {
              assert(added[i].human.includes(toks[i]), `turn ${i + 1} out of order (expected ${toks[i]})`);
            }
            return { turnsStarted: added.length, keysSent: 0 };
          });

          // Case (e): Antigravity only — message queued right as Stop arrives with pane still busy
          if (meta.key === 'agy') {
            await runCase('(e) agy stop race', async ({ turnsBefore, eventsBefore }) => {
              const busyTok = nonce('E0');
              await sendToSession(role, threadId, sessionName, `List 15 prime numbers with a short note each, then end with ${busyTok}.`);
              await h.waitFor(() => readTranscriptTurns(h, meta, threadId, sessionName).length > turnsBefore.length, 60000);
              const afterPrimerStart = readTranscriptTurns(h, meta, threadId, sessionName).length;
              const stopEv = await h.waitFor(() => h.events.slice(eventsBefore).find(e => e.session === sessionName && e.type === 'turn-ended'), 120000);
              const stopAt = Date.now();
              const tok = nonce('E1');
              await sendToSession(role, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);
              const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: afterPrimerStart, expectedNew: 1, eventsBefore: h.events.length - 1, timeoutMs: 180000 });
              const deliveredAt = Date.now();
              const added = turnsAfter.slice(afterPrimerStart);
              assert.equal(added.length, 1, `expected 1 turn, got ${added.length}`);
              assert(added[0].human.includes(tok), 'turn prompt missing token');
              notes.push(`Antigravity (${role}) (e): post-Stop delivery took ${deliveredAt - stopAt} ms; own-queue=${added.length === 1 ? 'no' : 'check'}`);
              return { turnsStarted: added.length, keysSent: 0 };
            });
          }

          // Case (f): scripted browser-terminal takeover after paste
          await runCase('(f) takeover Enter', async ({ turnsBefore, eventsBefore }) => {
            const tok = nonce('F');
            const view = `deliv-${meta.key}-${role}`;
            const generation = 'gen-1';
            const paneInfo = await h.callHub(`/api/sessions/${encodeURIComponent(sessionName)}/pane?typing_view=${view}&typing_generation=${generation}`);
            const typing = paneInfo.typing;
            assert(typing && typing.session_instance, 'pane typing metadata missing');

            await sendToSession(role, threadId, sessionName, `Reply with the single word ${tok} and nothing else.`);

            // Poll tightly (25ms) for the paste to appear in the tmux pane before Wheelchair presses Enter.
            const pasteDeadline = Date.now() + 30000;
            let pasted = false;
            while (Date.now() < pasteDeadline) {
              if (h.tmux('capture-pane', '-pt', sessionName).stdout.includes(tok)) { pasted = true; break; }
              await sleep(25);
            }
            assert(pasted, 'Timed out waiting for paste to appear in pane');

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

            // Verify Wheelchair sends no Enter while the typing lease is held.
            await sleep(2500);
            const midTurns = readTranscriptTurns(h, meta, threadId, sessionName);
            assert.equal(midTurns.length, turnsBefore.length, 'Wheelchair started turn while typing lease was held');

            const batch = await h.callHub(`/api/sessions/${encodeURIComponent(sessionName)}/typing`, 'POST', {
              op: 'batch',
              session_instance: acq.typing.session_instance,
              pane_generation: acq.typing.pane_generation,
              epoch: acq.typing.epoch,
              revision: acq.typing.revision,
              view,
              generation,
              seq: 1,
              entries: [{ key: 'Enter' }],
            });
            assert(batch.ok && batch.typing, 'typing batch Enter failed');

            await h.callHub(`/api/sessions/${encodeURIComponent(sessionName)}/typing`, 'POST', {
              op: 'release',
              session_instance: batch.typing.session_instance,
              pane_generation: batch.typing.pane_generation,
              epoch: batch.typing.epoch,
              revision: batch.typing.revision,
              view,
              generation,
            });

            const turnsAfter = await waitTurnsAndIdle({ meta, threadId, sessionName, turnsBefore: turnsBefore.length, expectedNew: 1, eventsBefore, timeoutMs: 120000 });
            const added = turnsAfter.slice(turnsBefore.length);
            assert.equal(added.length, 1, `expected 1 turn after takeover Enter, got ${added.length}`);
            assert(added[0].human.includes(tok), 'turn prompt missing token');
            return { turnsStarted: added.length, keysSent: 1 };
          });
        } catch (err) {
          rows.push({
            provider: meta.label,
            role,
            caseId: 'session setup',
            turnsStarted: 0,
            keysSent: 0,
            alerts: 'none',
            ok: false,
            detail: err.message,
          });
        } finally {
          if (sessionName) {
            await h.callMachine(`/v1/sessions/${encodeURIComponent(sessionName)}`, 'DELETE').catch(() => {});
          }
        }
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
    '- Machine crash between paste and Enter',
    '- Raw `tmux attach` typing',
    '- Missing Antigravity Stop',
    '- Provider-queued timeout',
    '- Hub restart mid-chain',
    ...notSignedIn.map(item => `- ${item}`),
  ];
  if (notes.length) {
    lines.push('', '## Observations', ...notes.map(n => `- ${n}`));
  }

  const markdown = lines.join('\n') + '\n';
  const outPath = options.outPath || path.join(process.env.TMPDIR || os.tmpdir(), `wheelchair-delivery-${Date.now()}.md`);
  fs.writeFileSync(outPath, markdown, 'utf8');
  process.stdout.write(markdown);
  console.log(`\nReport written to: ${outPath}`);

  const anyFailed = rows.some(r => !r.ok);
  return { exitCode: anyFailed ? 1 : 0, outPath, rows };
}

module.exports = { runDelivery, DELIVERY_PROVIDERS: Object.keys(PROVIDERS) };
