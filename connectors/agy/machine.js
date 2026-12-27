'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { StringDecoder } = require('node:string_decoder');
const { execFile } = require('node:child_process');
const c = require('../common');
const manifest = require('./manifest');
const { userInputText } = require('./input');
const { poolForModel } = require('./selection');
const { run } = require('../../machine/lib/usage-probe');
const { DUPLICATE_HEADERS, serverLabel } = require('../../machine/lib/project-mcp');
const onboarding = ['Choose your color scheme', 'Terms of Service & Data Use', 'Do you trust the contents of this project?', 'Requesting permission for:'];
const syntheticEndedSize = new Map();
function statSize(file) { try { return fs.statSync(file).size; } catch { return null; } }
function extractInputBox(pane) {
  const lines = pane.split('\n');
  const borders = [];
  for (let i = lines.length - 1; i >= 0 && borders.length < 2; i--) if (/^─{20,}\s*$/.test(lines[i].trimEnd())) borders.push(i);
  if (borders.length < 2) return null;
  const [bottomIdx, topIdx] = borders;
  const boxLines = lines.slice(topIdx + 1, bottomIdx);
  const cleanedBoxLines = boxLines.map((line, idx) => (idx === 0 ? line.replace(/^> ?/, '') : line));
  if (cleanedBoxLines.length > 1 && /^\s*[↑↓]\s+\d+\s+more\s+lines?\s*$/i.test(cleanedBoxLines[0])) cleanedBoxLines.shift();
  if (cleanedBoxLines.length > 1 && /^\s*[↑↓]\s+\d+\s+more\s+lines?\s*$/i.test(cleanedBoxLines[cleanedBoxLines.length - 1])) cleanedBoxLines.pop();
  const box = cleanedBoxLines.join('\n').trim();
  const footer = lines.slice(bottomIdx + 1).join('\n');
  const hasFooter = footer.includes('? for shortcuts') || /\b(?:auto|plan|safe)\s+·\s+/i.test(footer);
  const firstClean = (boxLines[0] || '').replace(/^> ?/, '').trimEnd();
  let wrappedPaste;
  if (hasFooter && boxLines.length > 1 && firstClean.length > 0) {
    if (boxLines.slice(1).every(line => /^ {2}\S/.test(line)) && !boxLines.slice(1).some(line => /^ {3}/.test(line))) {
      wrappedPaste = [firstClean, ...boxLines.slice(1).map(line => line.trimStart())].join(' ').trim();
    } else if (boxLines.slice(1).every(line => line.trim() === '' || /^ {2}/.test(line))) {
      wrappedPaste = [firstClean, ...boxLines.slice(1).map(line => line.trim() === '' ? '' : line.replace(/^ {2}/, '').trimEnd())].join('\n').trim();
    }
  }
  return { box, topIdx, bottomIdx, footer, ...(wrappedPaste !== undefined ? { wrappedPaste } : {}) };
}
function footerText(pane, extracted) { return extracted ? extracted.footer : pane.split('\n').filter(line => line.trim()).slice(-3).join('\n'); }
function isWorkingPane(pane, extracted) { return footerText(pane, extracted).includes('esc to cancel') || module.exports.promptText(pane); }
function isIdleFooter(pane, extracted) { return footerText(pane, extracted).includes('? for shortcuts') && !isWorkingPane(pane, extracted) && !onboarding.some(s => pane.includes(s)); }
function isEmptyOrPlaceholder(box) { return box === '' || /^Auto mode:/i.test(box); }
const FEEDBACK_SURVEY_HEADER = "How's the CLI experience so far?";
function findFeedbackSurveyLine(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].includes(FEEDBACK_SURVEY_HEADER)) return i;
  }
  return -1;
}
function hasFeedbackSurveyOverlay(pane, extracted) {
  if (typeof pane !== 'string' || !pane.includes(FEEDBACK_SURVEY_HEADER)) return false;
  const lines = pane.split('\n');
  const surveyIdx = findFeedbackSurveyLine(lines);
  if (surveyIdx < 0) return false;
  // If a real composer box appears below the survey text (e.g. scrollback), it is not an active overlay.
  if (extracted && extracted.bottomIdx > surveyIdx) return false;
  return true;
}
function isExactFeedbackSurvey(pane) {
  if (typeof pane !== 'string' || !pane.includes(FEEDBACK_SURVEY_HEADER)) return false;
  const extracted = extractInputBox(pane);
  if (onboarding.some(s => pane.includes(s)) || module.exports.promptText(pane) || isWorkingPane(pane, extracted)) return false;
  const lines = pane.split('\n');
  const surveyIdx = findFeedbackSurveyLine(lines);
  if (surveyIdx < 0) return false;
  if (extracted && extracted.bottomIdx > surveyIdx) return false;
  const tail = lines.slice(surveyIdx).map(line => line.trim()).filter(Boolean);
  if (!tail.length) return false;
  const allowedLine = line =>
    line === FEEDBACK_SURVEY_HEADER ||
    line === 'Help us improve:' ||
    /^(?:Help us improve:\s*)?\[1\]\s*Good\s+\[2\]\s*Fine\s+\[3\]\s*Bad\s+\[0\]\s*Skip$/.test(line) ||
    /^How's the CLI experience so far\?\s+(?:Help us improve:\s*)?\[1\]\s*Good\s+\[2\]\s*Fine\s+\[3\]\s*Bad\s+\[0\]\s*Skip$/.test(line) ||
    /^─{10,}$/.test(line);
  if (!tail.every(allowedLine)) return false;
  const joined = tail.join(' ');
  return joined.includes(FEEDBACK_SURVEY_HEADER) &&
    /\[1\]\s*Good\s+\[2\]\s*Fine\s+\[3\]\s*Bad\s+\[0\]\s*Skip/.test(joined);
}
function parseUsage(raw) {
  if (typeof raw === 'string') raw = JSON.parse(raw);
  if (raw?.status !== 'SUCCESS' || raw?.command?.name !== 'usage' || !Array.isArray(raw.command?.data?.groups)) throw new Error('invalid Antigravity usage response');
  const group = raw.command.data.groups.find(g => g?.name === 'Gemini Models');
  const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
  const window = pred => {
    const b = buckets.find(pred);
    if (!b || typeof b.remaining_fraction !== 'number' || !Number.isFinite(b.remaining_fraction)) return null;
    const used = Math.min(Math.max((1 - b.remaining_fraction) * 100, 0), 100);
    const reset = typeof b.reset_time === 'string' && b.reset_time.trim() ? Date.parse(b.reset_time) : NaN;
    return { used, resets_at: Number.isFinite(reset) && reset > 0 ? new Date(reset).toISOString() : null };
  };
  const five_hour = window(b => b?.window === '5h' || b?.id === 'gemini-5h');
  const week = window(b => b?.window === 'weekly' || b?.id === 'gemini-weekly');
  if (!five_hour && !week) throw new Error('no usage windows');
  return { five_hour, week, ...([five_hour, week].some(w => w && w.used >= 100) ? { reached: true } : {}) };
}
function parseSplitUsage(raw) {
  if (typeof raw === 'string') raw = JSON.parse(raw);
  if (raw?.status !== 'SUCCESS' || raw?.command?.name !== 'usage' || !Array.isArray(raw.command?.data?.groups)) throw new Error('invalid Antigravity usage response');
  const groups = raw.command.data.groups;
  function pool(name, prefix) {
    const matches = groups.filter(g => g?.name === name);
    if (!matches.length) return { state: 'absent' };
    if (matches.length !== 1 || !Array.isArray(matches[0].buckets)) return { state: 'invalid' };
    const result = { state: 'present' };
    for (const [key, label, id] of [['five_hour', '5h', `${prefix}-5h`], ['week', 'weekly', `${prefix}-weekly`]]) {
      const found = matches[0].buckets.filter(b => b?.window === label || b?.id === id);
      if (!found.length) continue;
      const b = found[0];
      if (found.length !== 1 || b?.window !== label || b?.id !== id || typeof b.remaining_fraction !== 'number' || !Number.isFinite(b.remaining_fraction) || b.remaining_fraction < 0 || b.remaining_fraction > 1) { (result.invalid_windows ||= []).push(key); continue; }
      const reset = typeof b.reset_time === 'string' ? Date.parse(b.reset_time) : NaN;
      result[key] = { used: (1 - b.remaining_fraction) * 100, resets_at: Number.isFinite(reset) && reset > 0 ? new Date(reset).toISOString() : null };
    }
    if (result.invalid_windows && !result.five_hour && !result.week) result.state = 'invalid';
    return result;
  }
  return { gemini: pool('Gemini Models', 'gemini'), 'third-party': pool('Claude and GPT models', '3p') };
}
function resolveAgyLaunch(model, effort) {
  const fallback = { agyLaunchModel: model, agyLaunchEffort: effort };
  const script = process.env.WHEELCHAIR_AGY_MODEL_SCRIPT || path.join(c.root, 'codex', 'model.sh');
  const timeout = Number(process.env.WHEELCHAIR_AGY_LAUNCH_TIMEOUT_MS) || 15000;
  return new Promise(resolve => {
    execFile(script, ['agy-launch', model, ...(effort ? [effort] : [])], { timeout }, (error, stdout) => {
      const match = !error && /^([^\t\r\n]+)\t([^\t\r\n]*)\n$/.exec(stdout);
      resolve(match ? { agyLaunchModel: match[1], agyLaunchEffort: match[2] } : fallback);
    });
  });
}
function parseAgyJson(out) {
  try { return JSON.parse(out.trim()); } catch {}
  for (const line of out.split('\n').reverse()) {
    try { const value = JSON.parse(line); if (value && typeof value === 'object' && !Array.isArray(value)) return value; } catch {}
  }
  return null;
}
// A bracketed paste can deliver line breaks as carriage returns.
function normalizeInput(text) { return text.replace(/\r\n?/g, '\n').trim(); }

function readJsonlComplete(file, fromOffset = 0) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const stat = fs.fstatSync(fd);
    if (stat.size < fromOffset) return { ok: false, truncated: true, dev: stat.dev, ino: stat.ino, size: stat.size, rows: [], completeOffset: 0 };
    const length = stat.size - fromOffset;
    const buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const n = fs.readSync(fd, buffer, read, length - read, fromOffset + read);
      if (!n) throw new Error('short transcript read');
      read += n;
    }
    const rows = [];
    let pos = 0;
    let completeOffset = fromOffset;
    while (pos < buffer.length) {
      const nl = buffer.indexOf(0x0a, pos);
      if (nl === -1) break;
      const line = buffer.subarray(pos, nl).toString('utf8').replace(/\r$/, '');
      const nextPos = nl + 1;
      if (!line.trim()) {
        pos = nextPos;
        completeOffset = fromOffset + nextPos;
        continue;
      }
      try {
        const row = JSON.parse(line);
        rows.push({ row, offset: fromOffset + pos, endOffset: fromOffset + nextPos });
        completeOffset = fromOffset + nextPos;
      } catch {
        break;
      }
      pos = nextPos;
    }
    return { ok: true, dev: stat.dev, ino: stat.ino, size: stat.size, rows, completeOffset };
  } catch {
    return { ok: false, rows: [], completeOffset: fromOffset };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
function matchAgyReceiptText(rawText, receipt) {
  const recorded = userInputText(rawText);
  if (recorded === null || !recorded.trim()) return false;
  const norm = normalizeInput(recorded);
  // Receipt text is the actual input, including any quoted transcript tags.
  if (typeof receipt?.text === 'string') return norm === normalizeInput(receipt.text);
  const fp = receipt?.text_fingerprint;
  if (typeof fp === 'string' && fp) {
    return crypto.createHash('sha256').update(recorded.trim()).digest('hex') === fp ||
      crypto.createHash('sha256').update(norm).digest('hex') === fp;
  }
  return false;
}
function stoppedInput(session, receipt, event, observed) {
  const b = receipt.boundary, src = event.source_evidence, t = src?.transcript;
  const conv = session.agy_conversation_id;
  if (!conv || event.conversation_id !== conv || src?.provider_ids?.conversation_id !== conv
      || b?.conversation_id !== conv || event.payload?.conversationId !== conv
      || event.payload?.continuationActive !== false || event.payload?.fullyIdle !== true
      || event.payload?.error || event.payload?.lastUserInput !== receipt.text
      || !b.file || b.file !== session.source_transcript || t?.path !== b.file
      || t.dev !== b.dev || t.ino !== b.ino || !Number.isSafeInteger(b.offset) || b.offset < 0
      || !Number.isSafeInteger(t.last_user_offset) || t.last_user_offset < b.offset
      || !Number.isSafeInteger(t.complete_offset)) return false;
  const data = observed || readJsonlComplete(b.file, b.offset);
  if (!data.ok || data.dev !== b.dev || data.ino !== b.ino || data.completeOffset < t.complete_offset) return false;
  const rows = data.rows.filter(item => item.endOffset <= t.complete_offset);
  const users = rows.filter(item => item.row?.type === 'USER_INPUT');
  if (users.length !== 1 || users[0].offset !== t.last_user_offset
      || rows.at(-1)?.endOffset !== t.complete_offset || !isTerminalAgyPlannerAtEnd(rows.slice(rows.indexOf(users[0]) + 1))) return false;
  const content = users[0].row.content;
  if (typeof content !== 'string') return false;
  if (userInputText(content)?.trim() === receipt.text.trim()) return 'complete';
  const marker = /\n<truncated \d+ bytes>\n\nNOTE: The output was truncated/.exec(content);
  const prefix = marker && content.slice(0, marker.index).replace(/^<USER_REQUEST>\n?/, '');
  return prefix && prefix.length < receipt.text.length && receipt.text.startsWith(prefix) ? 'shortened' : false;
}

// Only the stopped reconciliation path can supply this event. A shortened
// transcript alone, even with an identical prefix, never proves submission.
function stoppedInitialization(session, receipt, data, { stoppedEvent: event, turnId }) {
  const b = receipt.boundary, li = session.lead_input;
  const source = event?.source_evidence;
  const candidate = li?.pending_candidates?.[event?.source_id];
  const paste = receipt.paste_record;
  const sameLaunch = row => row?.session_instance === session.session_instance
    && row.pane_generation === session.pane_generation;
  if (!session.idle_start || !session.session_instance || !session.account || !Number.isInteger(session.pane_generation)
      || receipt.kind !== 'initialize' || receipt.disposition !== 'pending' || !receipt.attempt_id
      || !receipt.enter_attempted || !receipt.paste_succeeded || !sameLaunch(paste) || paste.physical?.target !== session.name
      || !sameLaunch(receipt) || receipt.account !== session.account || typeof receipt.text !== 'string' || !receipt.text.startsWith('[wc:role]')
      || !b.was_unbound || b.unbound || b.offset !== 0 || b.pane_generation !== session.pane_generation
      || b.account !== session.account || receipt.turn_id || receipt.transcript_record) return null;

  if (event?.origin?.account !== session.account || event.origin.generation !== session.pane_generation
      || !event.source_id || event.synthetic || event.type !== 'turn-ended' || event.payload?.hookEventName !== 'Stop'
      || event.session_instance !== session.session_instance || event.last_user_input !== receipt.text
      || event.agy_transcript !== b.file || event.payload.transcriptPath !== b.file
      || source?.provider !== 'agy' || source.session !== session.name || !sameLaunch(source) || source.account !== session.account
      || source.transcript?.complete_offset !== data.size || data.completeOffset !== data.size) return null;

  if (!candidate || candidate.source_id !== event.source_id || candidate.staged_turn_id !== turnId
      || Object.keys(li.pending_candidates).length !== 1 || Object.keys(li.receipts).length !== 1
      || li.receipts[receipt.id]?.attempt_id !== receipt.attempt_id
      || candidate.event?.source_id !== event.source_id || candidate.event.last_user_input !== receipt.text
      || !isDeepStrictEqual(candidate.event.source_evidence, source)
      || !isDeepStrictEqual(candidate.event.payload, event.payload)
      || stoppedInput(session, receipt, event, data) !== 'shortened') return null;
  const user = data.rows.find(item => item.row?.type === 'USER_INPUT');
  if (!user || user.offset !== 0 || !user.row.content.startsWith('<USER_REQUEST>\n[wc:role]')
      || turnId !== 'agy:' + session.agy_conversation_id + ':' + user.offset) return null;
  return user;
}

function isAgyPasteIndicator(box) {
  return /\[Pasted\b[^\]]*\]/i.test(box) || /\[\+\d+ lines?\]/i.test(box);
}
function isTerminalAgyPlannerAtEnd(rows) {
  const lastPlanner = [...rows].reverse().find(item => item.row?.type === 'PLANNER_RESPONSE');
  return Boolean(
    lastPlanner &&
    lastPlanner.row?.status === 'DONE' &&
    (!Array.isArray(lastPlanner.row.tool_calls) || lastPlanner.row.tool_calls.length === 0) &&
    rows.indexOf(lastPlanner) === rows.length - 1
  );
}
function agyPromptDetails(pane) {
  if (typeof pane !== 'string' || !module.exports.promptText(pane)) return null;
  const lines = pane.split('\n');
  const startIdx = lines.findIndex(line => line.includes('Requesting permission for:'));
  const searchStart = startIdx >= 0 ? startIdx : 0;
  const contentLines = lines.slice(searchStart);
  const optionRe = /^\s*(>\s*)?(\d+\.\s+.+?)\s*$/;
  let actionLine = null;
  let selectedAction = null;
  for (let i = searchStart; i < lines.length; i++) {
    const m = optionRe.exec(lines[i]);
    if (m && m[1]) {
      actionLine = i;
      selectedAction = m[2].trim();
      break;
    }
  }
  const actionVisible = actionLine !== null;
  return {
    recognized: true,
    scope: 'permission_prompt',
    action: selectedAction,
    action_visible: actionVisible,
    ...(actionVisible ? { action_line: actionLine } : {}),
    content_text: contentLines.join('\n').trim(),
    action_keys: actionVisible ? ['Enter', 'C-m', 'Up', 'Down', 'Escape', 'Tab'] : ['Up', 'Down', 'Escape', 'Tab'],
  };
}
function bindAgyLaunch(session, event) {
  if (session.agy_conversation_id) return session.agy_conversation_id === event?.conversation_id;
  if (!event?.conversation_id || !event?.agy_transcript) return false;
  // Older spooled Stop events carried the entire prompt.
  let role = event.role_input === true || (typeof event.last_user_input === 'string' && event.last_user_input.startsWith('[wc:role]'));
  if (!role) {
    try {
      const row = fs.readFileSync(event.agy_transcript, 'utf8').split('\n').map(line => { try { return JSON.parse(line); } catch { return null; } }).find(item => item?.type === 'USER_INPUT');
      role = typeof row?.content === 'string' && (row.content.startsWith('[wc:role]') || row.content.startsWith('<USER_REQUEST>\n[wc:role]'));
    } catch {}
  }
  if (!role) return false;
  session.agy_conversation_id = event.conversation_id;
  session.source_transcript = event.agy_transcript;
  return true;
}
function compactRows(session, baseline) {
  let fd;
  try {
    if (!session.source_transcript || !Number.isInteger(baseline.transcriptSize) || baseline.transcriptSize < 0) return { readable: false, rows: [] };
    const size = fs.statSync(session.source_transcript).size;
    if (size < baseline.transcriptSize) return { readable: false, truncated: true, rows: [] };
    fd = fs.openSync(session.source_transcript, 'r');
    const buffer = Buffer.alloc(size - baseline.transcriptSize);
    let read = 0;
    while (read < buffer.length) { const n = fs.readSync(fd, buffer, read, buffer.length - read, baseline.transcriptSize + read); if (!n) throw new Error('short transcript read'); read += n; }
    const lines = buffer.toString('utf8').split('\n'); lines.pop();
    const rows = [];
    for (const line of lines) { try { rows.push(JSON.parse(line)); } catch {} }
    return { readable: true, rows };
  } catch { return { readable: false, rows: [] }; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
function projectServers(session, context) {
    const servers = {}, warnings = [];
    const extras = context.tools ? context.extraServers || [] : [];
    if (context.tools && (context.mcp || extras.length)) {
      for (const [name, original] of [...Object.entries(context.mcp?.servers || {}), ...extras.map(({ name, entry }) => [name, entry])]) {
        const entry = Object.hasOwn(context.replaceEntries || {}, name) ? context.replaceEntries[name] : original;
        if (entry === null) continue;
        let reason, translated;
        if (!/^[A-Za-z0-9_-]+$/.test(name)) reason = 'its name must use only letters, digits, _ and -';
        else if (entry.type === 'sse') reason = 'uses sse, which Antigravity does not support here';
        else if (entry.type === 'http') {
          const headers = entry.headers || {}, names = Object.keys(headers);
          if (entry[DUPLICATE_HEADERS] || new Set(names.map(key => key.toLowerCase())).size !== names.length) reason = 'has the same header twice';
          else if ([entry.url, ...names, ...Object.values(headers)].some(value => value.includes('${'))) reason = 'uses ${...} that Antigravity cannot pass through';
          else translated = { type: 'http', url: entry.url, headers };
        } else {
          const env = {}, fields = [entry.command, ...(entry.args || [])];
          for (const [key, value] of Object.entries(entry.env || {})) {
            if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && value === '${' + key + '}') continue;
            fields.push(key, value);
            Object.defineProperty(env, key, { value, enumerable: true, writable: true, configurable: true });
          }
          if (fields.some(value => value.includes('${'))) reason = 'uses ${...} that Antigravity cannot pass through';
          else translated = session.primary_worktree ? { command: 'sh', args: ['-c', 'cd "$1" && shift && exec "$@"', 'wheelchair-mcp', session.primary_worktree, entry.command.includes('/') && !path.isAbsolute(entry.command) ? path.resolve(session.primary_worktree, entry.command) : entry.command, ...(entry.args || [])], env } : { command: entry.command, args: entry.args || [], env };
        }
        if (!reason && name === 'wheelchair-tools' && extras.some(extra => extra.name === name && extra.folder === 'bridge')) translated.timeoutSeconds = 260;
        if (reason) warnings.push({ names: [name], text: `${serverLabel(name)}: skipped on Antigravity: ${reason}` });
        else Object.defineProperty(servers, name, { value: translated, enumerable: true, writable: true, configurable: true });
      }
    }
    return { servers, warnings, extras };
}
module.exports = {
  native: require('./native'),
  signInEnv: ['GEMINI_', 'GOOGLE_', 'ANTIGRAVITY_'],
  nativeServers(session, context, { version, removed } = {}) {
    const initial = projectServers(session, context);
    const loadedRows = result => [...c.loadedTools(Object.keys(result.servers).filter(name => !result.extras.some(extra => extra.name === name)), context.mcp, context.mount, context.replaceEntries), ...result.extras.filter(extra => Object.hasOwn(result.servers, extra.name)).map(extra => ({ name: extra.name, windows: !!extra.windows, wrapped: !!extra.wrapped, unity: !!extra.unity }))];
    const floor = c.nativeServerFloor(loadedRows(initial), version, require('./manifest').serverMinVersion, 'Antigravity');
    if (floor) return floor;
    const replacements = { ...context.replaceEntries }, warnings = [];
    for (const [name, original] of [...Object.entries(context.mcp?.servers || {}), ...initial.extras.map(extra => [extra.name, extra.entry])]) {
      const entry = Object.hasOwn(replacements, name) ? replacements[name] : original;
      const variable = c.removedServerName(entry, removed);
      if (variable) { replacements[name] = null; warnings.push({ names: [name], text: `tool ${name}: left out because it references removed environment variable ${variable}` }); }
    }
    const result = projectServers(session, { ...context, replaceEntries: replacements });
    const loaded = loadedRows(result), names = c.nativeServerAliases(loaded.map(row => row.name));
    const servers = loaded.map((row, i) => {
      const entry = result.servers[row.name];
      return entry.type === 'http' ? { type: 'http', name: names[i], url: entry.url, headers: Object.entries(entry.headers || {}).map(([name, value]) => ({ name, value })) } : { name: names[i], command: entry.command, args: entry.args || [], env: Object.entries(entry.env || {}).map(([name, value]) => ({ name, value })) };
    });
    return { servers: servers.length ? servers : null, names, loaded, warnings: [...result.warnings, ...warnings] };
  },
  nativeIdentity: conversation => ({ agy_conversation_id: conversation }),
  messageStartRecoverDraftMismatch: true,
  splitQuotas: { defaultPool: manifest.provider, pools: manifest.usage.pools },
  poolForModel,
  recognizePane: text => text.includes('Antigravity CLI'),

  stepVocabulary: c.stepVocabularies.codexStyle,
  loginEnv: () => ({}), sessionNameEnv: true, parseUsage, parseSplitUsage,
  usageProbe(dir, options = {}) { return run('agy', ['-p', '/usage', '--output-format', 'json'], { ...options, env: { ...process.env }, parse: options.split_quotas === 1 ? raw => ({ pools: parseSplitUsage(raw) }) : parseUsage }); },
  modelCatalog(dir) {
    const script = process.env.WHEELCHAIR_AGY_MODEL_SCRIPT || path.join(c.root, 'codex', 'model.sh');
    return new Promise(resolve => execFile(script, ['agy-catalog'], { timeout: 15000 }, (error, stdout) => {
      if (error) return resolve({ state: 'unknown', models: [] });
      try {
        const catalog = JSON.parse(stdout);
        if (!['known', 'unknown'].includes(catalog.state) || !Array.isArray(catalog.models) ||
            !catalog.models.every(row => row && typeof row.value === 'string' && typeof row.label === 'string' && Array.isArray(row.efforts) && ['gemini', 'third-party'].includes(row.pool))) throw new Error('invalid catalog');
        resolve(catalog.state === 'unknown' ? { state: 'unknown', models: [] } : catalog);
      } catch { resolve({ state: 'unknown', models: [] }); }
    }));
  },
  prepare() {
    const file = path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
    const wanted = { Stop: [{ type: 'command', command: `${c.quote(path.join(c.root, 'machine', 'hook.sh'))} agy` }] };
    let data = {}, mode = 0o644;
    try {
      const text = fs.readFileSync(file, 'utf8');
      mode = fs.statSync(file).mode & 0o7777;
      data = JSON.parse(text);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error("Couldn't update Antigravity's hooks file");
    }
    if (JSON.stringify(data.wheelchair) === JSON.stringify(wanted)) return;
    data.wheelchair = wanted;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode });
    fs.chmodSync(temp, mode);
    fs.renameSync(temp, file);
  },
  async launchContext(service, input, session) {
    if (!input.model) return {};
    const resolved = await resolveAgyLaunch(input.model, session.effort);
    return input.quota_pool ? { ...resolved, agyLaunchModel: input.model } : resolved;
  },
  asideModel: /^[a-z0-9][a-z0-9._-]{0,63}$/,
  async asidePrepare(runChild, onSpawn, input) { const resolved = await resolveAgyLaunch(input.model, input.effort); return { servers: [], ...resolved, ...(input.quota_pool ? { agyLaunchModel: input.model } : {}) }; },
  asideArgv(input, context) {
    const model = context.prepared?.agyLaunchModel ?? input.model;
    const effort = context.prepared?.agyLaunchEffort ?? input.effort;
    const text = input.mode === 'fork' ? `${context.prompt}\n\n${context.message}` : context.message;
    return ['agy', `-p=${text}`, '--output-format', 'json', '--disable-slash-commands', '--settings', JSON.stringify({ trustedWorkspaces: [input.cwd] }), '--dangerously-skip-permissions', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []), ...(input.mode === 'resume' ? ['--conversation', input.from] : [])];
  },
  asideMessage() { return ''; },
  asideResult(input, result) {
    const parsed = parseAgyJson(result.out);
    const limit = /quota|rate.?limit|resource.?exhausted|429/i.test([parsed?.error, result.err, result.out].filter(Boolean).join('\n'));
    const convId = typeof parsed?.conversation_id === 'string' && parsed.conversation_id.trim() ? parsed.conversation_id.trim() : null;
    const reply = typeof parsed?.response === 'string' ? parsed.response.trim() : '';
    if (result.code === 0 && parsed?.status === 'SUCCESS' && reply && (input.mode === 'resume' || convId)) return { state: 'ok', reply, conversation_id: convId || input.from, limit: false };
    if (parsed?.status === 'SUCCESS' && !reply && Array.isArray(parsed.denied_actions) && parsed.denied_actions.length) return { state: 'failed', error: 'Antigravity blocked a tool action in headless mode', limit: false };
    const error = (typeof parsed?.error === 'string' && parsed.error.trim()) || result.err.split('\n').map(line => line.trim()).filter(Boolean).pop() || (result.code !== 0 ? 'Antigravity failed' : 'Antigravity ended without a reply');
    return { state: 'failed', error, limit };
  },
  command(input, session, worktree, context) {
    if (session?.project_lead_helper === true) {
      throw Object.assign(new Error('project-chat researcher helpers require a provider with enforced read-only mode (codex, claude, or openrouter)'), { status: 400 });
    }
    const model = context.agyLaunchModel ?? input.model;
    const effort = context.agyLaunchEffort ?? session.effort;
    const settingsPath = path.join(context.stateDir, 'settings', `${session.name}.json`);
    const { servers, warnings, extras } = projectServers(session, context);
    let toolFiles;
    if (Object.keys(servers).length) {
      const dir = path.join(context.stateDir, 'agy-tools', encodeURIComponent(session.name));
      const plugin = path.join(dir, '.agents', 'plugins', 'wheelchair-project');
      toolFiles = { dir, files: [
        { path: path.join(plugin, 'plugin.json'), text: JSON.stringify({ name: 'wheelchair-project', version: '1' }, null, 2) + '\n' },
        { path: path.join(plugin, 'mcp_config.json'), text: JSON.stringify({ mcpServers: servers }, null, 2) + '\n' },
      ] };
    }
    return { loaded: [...c.loadedTools(Object.keys(servers).filter(name => !extras.some(extra => extra.name === name)), context.mcp, context.mount, context.replaceEntries), ...extras.filter(extra => Object.hasOwn(servers, extra.name)).map(extra => ({ name: extra.name, windows: !!extra.windows, wrapped: !!extra.wrapped, unity: !!extra.unity }))], ...(warnings.length ? { warnings } : {}), ...(toolFiles ? { toolFiles } : {}), settingsPath, settings: { trustedWorkspaces: [worktree], queuedMessages: 'send-immediately' }, argv: ['agy', '--settings', settingsPath, ...(toolFiles ? ['--add-dir', toolFiles.dir] : []), '--dangerously-skip-permissions', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])] };
  },
  firstMessage(input, promptPath) { const first = input.brief || input.first_message || ''; return `[wc:role] Role: ${input.role}\nRead ${promptPath} before responding: it holds your role rules and card rules. Read it again only if it is no longer in your context.\n\n${first}`; },
  readyText(session, pane) { return pane.includes('? for shortcuts') && !onboarding.some(s => pane.includes(s)); },
  answerPrompts() { return null; },
  promptText(pane) { return pane.includes('Requesting permission for:') && pane.includes('Run this command?'); },
  findTranscript(session) {
    if (session.source_transcript) return session.source_transcript;
    // ACP supplies the conversation ID directly. A Stop hook may never run.
    const id = session.agy_conversation_id;
    if (session.transport !== 'native' || typeof id !== 'string'
        || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return null;
    const root = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain');
    try {
      const file = path.join(fs.realpathSync(root), id, '.system_generated', 'logs', 'transcript.jsonl');
      if (fs.realpathSync(file) !== file || !fs.statSync(file).isFile()) return null;
      return file;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  },
  hookEvent(raw) {
    if (raw.hookEventName !== 'Stop') return null;
    const error = typeof raw.error === 'string' ? raw.error : '';
    const base = {
      conversation_id: raw.conversationId,
      agy_transcript: raw.transcriptPath,
      role_input: typeof raw.lastUserInput === 'string' && raw.lastUserInput.startsWith('[wc:role]'),
      payload: { continuationActive: raw.continuationActive },
    };
    if (raw.terminationReason === 'error' || error) return { type: /quota|rate.?limit|resource.?exhausted|429/i.test(error) ? 'limit-hit' : 'turn-failed', error: error || 'unknown', ...base };
    return { type: 'turn-ended', ...base };
  },
  submitBaseline(session, pane, options = {}) {
    syntheticEndedSize.delete(session.name);
    const bound = Boolean(session.source_transcript), transcriptSize = bound ? statSize(session.source_transcript) : null;
    const extracted = extractInputBox(pane), wasBusy = isWorkingPane(pane, extracted), wasIdle = isIdleFooter(pane, extracted);
    const inputBox = extracted ? extracted.box : null, hasPendingText = (!wasBusy || options?.midTurn === true) && extracted !== null && !isEmptyOrPlaceholder(extracted.box);
    return { bound, transcriptSize, wasBusy, wasIdle, inputBox, hasPendingText };
  },
  submitCheck(session, pane, baseline, text, options = {}) {
    let transcriptReadable = true;
    if (baseline.bound) {
      if (baseline.transcriptSize === null) transcriptReadable = false;
      else {
        let fd;
        try {
          const size = fs.statSync(session.source_transcript).size;
          if (size < baseline.transcriptSize) transcriptReadable = false;
          else if (size > baseline.transcriptSize) {
            fd = fs.openSync(session.source_transcript, 'r');
            const buffer = Buffer.alloc(size - baseline.transcriptSize);
            let read = 0;
            while (read < buffer.length) { const n = fs.readSync(fd, buffer, read, buffer.length - read, baseline.transcriptSize + read); if (!n) throw new Error('short transcript read'); read += n; }
            const lines = buffer.toString('utf8').split('\n'); lines.pop();
            for (const line of lines) { try { if (JSON.parse(line)?.type === 'USER_INPUT') return 'accepted'; } catch {} }
          }
        } catch { transcriptReadable = false; } finally { if (fd !== undefined) fs.closeSync(fd); }
      }
    }
    if (!baseline.bound && session.source_transcript && !options?.midTurn) return 'accepted';
    if (baseline.wasBusy) {
      if (!options?.midTurn) return 'accepted';
      const extracted = extractInputBox(pane);
      if (extracted !== null && !isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)) return 'pending-enter';
      if (extracted !== null && isIdleFooter(pane, extracted) && isEmptyOrPlaceholder(extracted.box) && (!baseline.bound || transcriptReadable)) return 'dropped';
      return 'accepted';
    }
    const extracted = extractInputBox(pane);
    if (isWorkingPane(pane, extracted)) return 'accepted';
    if (!baseline.bound && typeof text === 'string' && text.startsWith('[wc:role]') && extracted !== null && pane.split('\n').slice(0, extracted.topIdx).some(line => line.includes('> [wc:role]'))) return 'accepted';
    if (extracted === null) return 'inconclusive';
    if (!isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)) return 'pending-enter';
    if (isIdleFooter(pane, extracted) && isEmptyOrPlaceholder(extracted.box) && (!baseline.bound || transcriptReadable)) return 'dropped';
    return 'inconclusive';
  },
  submitEvidence(session, baseline, text) {
    const wanted = typeof text === 'string' ? normalizeInput(text) : '';
    if (!baseline.bound || !wanted) return false;
    return compactRows(session, baseline).rows.some(row => {
      const recorded = row?.type === 'USER_INPUT' ? userInputText(row.content) : null;
      return recorded !== null && normalizeInput(recorded) === wanted;
    });
  },
  contextTokens(session) {
    if (!session.source_transcript) return null;
    let fd, total = null;
    try {
      const size = fs.statSync(session.source_transcript).size;
      fd = fs.openSync(session.source_transcript, 'r');
      const buffer = Buffer.alloc(64 * 1024), decoder = new StringDecoder('utf8');
      let offset = 0, leftover = '';
      while (offset < size) {
        const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
        if (!n) throw new Error('short transcript read');
        offset += n;
        const lines = (leftover + decoder.write(buffer.subarray(0, n))).split('\n'); leftover = lines.pop();
        for (const line of lines) {
          try {
            const row = JSON.parse(line);
            if (row?.type === 'CHECKPOINT') total = null;
            else if (row?.type === 'PLANNER_RESPONSE') total = (Number(row.input_tokens) || 0) + (Number(row.cache_read_tokens) || 0);
          } catch {}
        }
      }
      return Number.isInteger(total) && total > 0 ? total : null;
    } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
  },
  compactCommand() { return '/compact'; },
  compactReady(session, pane) {
    const extracted = extractInputBox(pane);
    return Boolean(session.source_transcript) && statSize(session.source_transcript) !== null && extracted !== null && isIdleFooter(pane, extracted) && !isWorkingPane(pane, extracted) && isEmptyOrPlaceholder(extracted.box);
  },
  compactAccepted(session, pane, baseline) {
    const appended = compactRows(session, baseline);
    if (appended.rows.some(row => row?.type === 'USER_INPUT' || row?.type === 'CHECKPOINT')) return 'accepted';
    const extracted = extractInputBox(pane);
    if (isWorkingPane(pane, extracted)) return 'accepted';
    if (extracted === null) return 'inconclusive';
    if (!isEmptyOrPlaceholder(extracted.box)) return 'pending-enter';
    if (isIdleFooter(pane, extracted) && appended.readable) return 'dropped';
    return 'inconclusive';
  },
  compactState(session, pane, baseline) {
    if (onboarding.some(s => pane.includes(s)) || module.exports.promptText(pane)) return 'failed';
    const appended = compactRows(session, baseline);
    if (appended.truncated) return 'failed';
    if (!appended.readable) return 'running';
    const extracted = extractInputBox(pane);
    return appended.rows.some(row => row?.type === 'CHECKPOINT' && row.status === 'DONE') && extracted !== null && isIdleFooter(pane, extracted) && !isWorkingPane(pane, extracted) && isEmptyOrPlaceholder(extracted.box) ? 'done' : 'running';
  },
  idleTurnState(session, pane) {
    if (!session.agy_conversation_id || !session.source_transcript) return { state: 'unknown' };
    const extracted = extractInputBox(pane);
    if (isWorkingPane(pane, extracted) || !isIdleFooter(pane, extracted)) return { state: 'busy' };
    if (extracted === null || !isEmptyOrPlaceholder(extracted.box)) return { state: 'unknown' };
    const watermark = Number.isInteger(session.turn_transcript_offset) && session.turn_transcript_offset >= 0 ? session.turn_transcript_offset : 0;
    let fd, sawUserInput = false, lastType = null;
    try {
      const size = fs.statSync(session.source_transcript).size;
      if (size <= watermark) return { state: 'busy' };
      fd = fs.openSync(session.source_transcript, 'r');
      const buffer = Buffer.alloc(64 * 1024), decoder = new StringDecoder('utf8');
      let offset = watermark, leftover = '';
      while (offset < size) {
        const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
        if (!n) throw new Error('short transcript read');
        offset += n; const lines = (leftover + decoder.write(buffer.subarray(0, n))).split('\n'); leftover = lines.pop();
        for (const line of lines) { try { const row = JSON.parse(line); if (row?.type === 'USER_INPUT' || row?.type === 'PLANNER_RESPONSE') { if (row.type === 'USER_INPUT') sawUserInput = true; lastType = row.type; } } catch {} }
      }
    } catch { return { state: 'unknown' }; } finally { if (fd !== undefined) fs.closeSync(fd); }
    if (sawUserInput && lastType === 'PLANNER_RESPONSE') return { state: 'idle-finished', event: { type: 'turn-ended', conversation_id: session.agy_conversation_id, agy_transcript: session.source_transcript, synthetic: true } };
    return { state: 'busy' };
  },
  onTurnEnded(session, event) {
    if (!bindAgyLaunch(session, event)) return { ignored: true };
    if (event.synthetic) syntheticEndedSize.set(session.name, statSize(session.source_transcript));
    else if (syntheticEndedSize.has(session.name)) {
      const expected = syntheticEndedSize.get(session.name), current = statSize(session.source_transcript);
      syntheticEndedSize.delete(session.name);
      if (session.turn_active === false && expected != null && current === expected) return { ignored: true };
    }
    const context_tokens = module.exports.contextTokens(session);
    return { ...(context_tokens != null ? { context_tokens } : {}) };
  },
  leadInputComposer(session, pane) {
    if (typeof pane !== 'string') return { focused: false, empty: false };
    const extracted = extractInputBox(pane);
    if (onboarding.some(s => pane.includes(s)) || module.exports.promptText(pane) || hasFeedbackSurveyOverlay(pane, extracted)) {
      return { focused: false, empty: extracted ? isEmptyOrPlaceholder(extracted.box) : false };
    }
    if (!extracted) return { focused: false, empty: false };
    if (isEmptyOrPlaceholder(extracted.box)) return { focused: true, empty: true };
    if (isAgyPasteIndicator(extracted.box)) return { focused: true, empty: false, pasteIndicator: true, paste_text: extracted.box };
    return { focused: true, empty: false, draft: extracted.box, ...(extracted.wrappedPaste !== undefined ? { wrappedPaste: extracted.wrappedPaste } : {}) };
  },
  dismissOverlayKeys(session, pane) {
    return isExactFeedbackSurvey(pane) ? ['0'] : null;
  },
  observeTerminalState(session, pane) {
    const composerState = module.exports.leadInputComposer(session, pane);
    const extracted = typeof pane === 'string' ? extractInputBox(pane) : null;
    const prompt = agyPromptDetails(pane);
    const hasModal = typeof pane === 'string' && (onboarding.some(s => pane.includes(s)) || hasFeedbackSurveyOverlay(pane, extracted));
    const focus = prompt ? 'prompt' : (hasModal ? 'modal' : (composerState.focused ? 'composer' : 'unknown'));
    const working = typeof pane === 'string' && isWorkingPane(pane, extracted);
    return {
      focus,
      prompt: prompt || { recognized: false, scope: null, action: null, action_visible: false, allowed_keys: [] },
      composer: {
        found: Boolean(extracted),
        focused: composerState.focused,
        empty: composerState.empty,
        ...(composerState.draft !== undefined ? { draft_text: composerState.draft } : {}),
        ...(composerState.wrappedPaste !== undefined ? { wrapped_paste_text: composerState.wrappedPaste } : {}),
        ...(composerState.pasteIndicator ? { paste_indicator: true, paste_text: composerState.paste_text } : {}),
        idle_footer: typeof pane === 'string' && isIdleFooter(pane, extracted),
      },
      ...(working ? { run: { active: true } } : {}),
    };
  },
  leadInputBoundary(session, pane, options = {}) {
    if (!session?.source_transcript || !session?.agy_conversation_id) return options.kind === 'initialize' && session?.idle_start && !session.source_transcript ? (options.unbound_boundary || { unbound: true, was_unbound: true, pane_generation: session.pane_generation ?? null, created_at: new Date().toISOString() }) : null;
    const res = readJsonlComplete(session.source_transcript, 0);
    if (!res.ok) return null;
    return {
      cli: 'agy',
      conversation_id: session.agy_conversation_id,
      file: session.source_transcript,
      dev: res.dev,
      ino: res.ino,
      offset: res.completeOffset,
      account: session.account || null,
    };
  },
  // Offline diagnostics only. A hook can echo a complete input even when
  // the transcript omits its tail. Neither observation settles a receipt.
  auditStoppedInput(session, receipt, event) {
    return stoppedInput(session, receipt, event);
  },
  // Archive keeps a stopped session while its final result is unconfirmed.
  // Only a complete transcript ending at that exact assignment can release it.
  archivedResultEvidence(session, receipt) {
    const b = receipt.boundary;
    const conv = session.agy_conversation_id;
    if (!conv || !b?.file || b.file !== session.source_transcript || b.account !== session.account
        || b.conversation_id !== conv || !Number.isSafeInteger(b.offset) || b.offset < 0) return null;
    const data = readJsonlComplete(b.file, b.offset);
    if (!data.ok || data.dev !== b.dev || data.ino !== b.ino || data.size !== data.completeOffset) return null;
    const [first, ...rest] = data.rows;
    if (first?.offset !== b.offset || first.row?.type !== 'USER_INPUT'
        || userInputText(first.row.content)?.trim() !== receipt.text.trim()
        || rest.some(item => item.row?.type === 'USER_INPUT') || !isTerminalAgyPlannerAtEnd(rest)) return null;
    const turn = 'agy:' + conv + ':' + first.offset;
    if (Object.values(session.lead_input.receipts).some(other => other && other.id !== receipt.id &&
        (other.turn_id === turn || other.transcript_record?.offset === first.offset))) return null;
    return { turn_id: turn, transcript_record: { offset: first.offset, end_offset: first.endOffset,
      step_index: first.row.step_index ?? null, created_at: first.row.created_at ?? null } };
  },
  leadInputEvidence(session, receipt, pane, stopped) {
    const boundary = receipt?.boundary;
    if (boundary?.unbound && session?.source_transcript && session.agy_conversation_id && boundary.pane_generation === (session.pane_generation ?? null)) {
      const res = readJsonlComplete(session.source_transcript, 0);
      if (res.ok) Object.assign(boundary, { unbound: false, file: session.source_transcript, dev: res.dev, ino: res.ino, offset: 0, conversation_id: session.agy_conversation_id, account: session.account || null });
    }
    if (!boundary?.file) return { disposition: 'pending' };
    if (boundary.account && session?.account && boundary.account !== session.account) return { disposition: 'pending' };
    if (boundary.conversation_id && session?.agy_conversation_id && boundary.conversation_id !== session.agy_conversation_id) return { disposition: 'pending' };
    const res = readJsonlComplete(boundary.file, boundary.offset || 0);
    if (!res.ok || res.dev !== boundary.dev || res.ino !== boundary.ino) return { disposition: 'pending' };
    const claimedOffsets = new Set();
    for (const other of Object.values(session?.lead_input?.receipts || {})) {
      if (!other || (receipt?.id && other.id === receipt.id)) continue;
      if (Number.isInteger(other.transcript_record?.offset)) claimedOffsets.add(other.transcript_record.offset);
    }
    const matches = res.rows.filter(item =>
      item.row?.type === 'USER_INPUT' &&
      !claimedOffsets.has(item.offset) &&
      matchAgyReceiptText(item.row.content, receipt)
    );
    const recovered = !matches.length && stopped && stoppedInitialization(session, receipt, res, stopped);
    if (!recovered && matches.length !== 1) return { disposition: 'pending' };
    const matched = recovered || matches[0];
    const matchIdx = res.rows.indexOf(matched);
    const nextUserIdx = res.rows.findIndex((item, idx) => idx > matchIdx && item.row?.type === 'USER_INPUT');
    const turnRows = res.rows.slice(matchIdx + 1, nextUserIdx === -1 ? res.rows.length : nextUserIdx);
    const hasTerminalPlanner = isTerminalAgyPlannerAtEnd(turnRows);
    const extracted = typeof pane === 'string' ? extractInputBox(pane) : null;
    const turnEnded = hasTerminalPlanner && (!!recovered || nextUserIdx !== -1 || (typeof pane === 'string' && isIdleFooter(pane, extracted)));
    const convId = boundary.conversation_id || session?.agy_conversation_id || 'unknown';
    const rowTurnId = `agy:${convId}:${matched.offset}`;
    const intendedTurnId = receipt.intended_turn_id || receipt.turn_id || null;
    let sameTurn = Boolean(intendedTurnId && rowTurnId === intendedTurnId);
    if (!sameTurn && receipt.intent === 'send_now' && intendedTurnId) {
      const rowCompat = (!matched.row?.turn_id || matched.row.turn_id === intendedTurnId) &&
        (!matched.row?.intended_turn_id || matched.row.intended_turn_id === intendedTurnId) &&
        (!matched.row?.target_turn_id || matched.row.target_turn_id === intendedTurnId);
      if (!rowCompat) return { disposition: 'pending' };
      if (matched.row?.same_turn === true || matched.row?.steering === true) {
        sameTurn = true;
      } else {
        const fullRes = readJsonlComplete(boundary.file, 0);
        if (fullRes.ok) {
          const beforeMatch = fullRes.rows.filter(item => item.offset < matched.offset);
          const intendedIdx = beforeMatch.findIndex(item => item.row?.type === 'USER_INPUT' && `agy:${convId}:${item.offset}` === intendedTurnId);
          if (intendedIdx !== -1) {
            const between = beforeMatch.slice(intendedIdx + 1);
            const hasNewerUser = between.some(item => item.row?.type === 'USER_INPUT');
            const endedBeforeMatch = isTerminalAgyPlannerAtEnd(between);
            if (!hasNewerUser && !endedBeforeMatch) {
              sameTurn = true;
            }
          }
        }
      }
    }
    const resolvedTurnId = sameTurn ? intendedTurnId : ((receipt.turn_id && receipt.intent !== 'send_now') ? receipt.turn_id : rowTurnId);
    return {
      disposition: 'accepted',
      turn_id: resolvedTurnId,
      turn_state: turnEnded ? 'ended' : 'active',
      ...(sameTurn ? { same_turn: true } : {}),
      transcript_record: {
        offset: matched.offset,
        end_offset: matched.endOffset,
        step_index: matched.row.step_index ?? null,
        created_at: matched.row.created_at ?? null,
      },
      boundary: { ...boundary, offset: res.completeOffset },
    };
  },
  leadInputTurn(session, pane, state) {
    const requestedTurnId = state?.turn_id || state?.active_turn_id || null;
    if (!session?.source_transcript || !session?.agy_conversation_id) {
      return { turn_id: requestedTurnId, turn_state: 'unknown' };
    }
    const convId = session.agy_conversation_id;
    const fromOffset = Number.isInteger(state?.offset)
      ? state.offset
      : (Number.isInteger(session.turn_transcript_offset) ? session.turn_transcript_offset : 0);
    let res = readJsonlComplete(session.source_transcript, fromOffset);
    if (!res.ok) {
      return { turn_id: requestedTurnId, turn_state: 'unknown' };
    }

    const receipts = Object.values(state?.receipts || session?.lead_input?.receipts || {}).filter(Boolean);
    const findOriginalIdx = rows => {
      if (!requestedTurnId) return -1;
      const byCoord = rows.findIndex(item => item.row?.type === 'USER_INPUT' && `agy:${convId}:${item.offset}` === requestedTurnId);
      if (byCoord !== -1) return byCoord;
      const receiptOffsets = new Set(
        receipts
          .filter(r => (r.disposition === 'accepted' || r.disposition === undefined) && r.turn_id === requestedTurnId && Number.isInteger(r.transcript_record?.offset))
          .map(r => r.transcript_record.offset)
      );
      if (receiptOffsets.size > 0) {
        return rows.findIndex(item => item.row?.type === 'USER_INPUT' && receiptOffsets.has(item.offset));
      }
      return rows.findIndex(item => item.row?.type === 'USER_INPUT' && item.row?.turn_id === requestedTurnId);
    };

    let targetIdx = findOriginalIdx(res.rows);
    if (requestedTurnId && targetIdx === -1 && fromOffset > 0) {
      const fullRes = readJsonlComplete(session.source_transcript, 0);
      if (fullRes.ok) {
        const fullTargetIdx = findOriginalIdx(fullRes.rows);
        if (fullTargetIdx !== -1) {
          res = fullRes;
          targetIdx = fullTargetIdx;
        }
      }
    }

    const extracted = typeof pane === 'string' ? extractInputBox(pane) : null;
    const working = typeof pane === 'string' && isWorkingPane(pane, extracted);
    const idleFooter = typeof pane === 'string' && isIdleFooter(pane, extracted);

    if (requestedTurnId) {
      if (targetIdx === -1) {
        return { turn_id: requestedTurnId, turn_state: 'unknown' };
      }
      let anchorIdx = targetIdx;
      for (let i = targetIdx + 1; i < res.rows.length; i++) {
        const item = res.rows[i];
        if (item.row?.type !== 'USER_INPUT') continue;
        const between = res.rows.slice(anchorIdx + 1, i);
        if (isTerminalAgyPlannerAtEnd(between)) {
          return { turn_id: requestedTurnId, turn_state: 'ended' };
        }
        const claimingReceipts = receipts.filter(r =>
          (r.disposition === 'accepted' || r.disposition === undefined) &&
          r.transcript_record?.offset === item.offset
        );
        const receiptTurnIds = new Set(claimingReceipts.map(r => r.turn_id).filter(Boolean));
        if (receiptTurnIds.size > 1) {
          return { turn_id: requestedTurnId, turn_state: 'unknown' };
        }
        const claimedTurnId = receiptTurnIds.size === 1 ? [...receiptTurnIds][0] : null;
        const rowTurnId = typeof item.row.turn_id === 'string' && item.row.turn_id ? item.row.turn_id : null;
        if (claimedTurnId && rowTurnId && claimedTurnId !== rowTurnId) {
          return { turn_id: requestedTurnId, turn_state: 'unknown' };
        }
        const isDirectSameTurn = Boolean(
          rowTurnId === requestedTurnId ||
          ((item.row.same_turn === true || item.row.steering === true) &&
            (!rowTurnId || rowTurnId === requestedTurnId) &&
            (!item.row.intended_turn_id || item.row.intended_turn_id === requestedTurnId) &&
            (!item.row.target_turn_id || item.row.target_turn_id === requestedTurnId))
        );
        if (claimedTurnId === requestedTurnId || (!claimedTurnId && isDirectSameTurn)) {
          anchorIdx = i;
          continue;
        }
        const successorTurnId = (claimedTurnId && claimedTurnId !== requestedTurnId)
          ? claimedTurnId
          : ((rowTurnId && rowTurnId !== requestedTurnId) ? rowTurnId : null);
        if (successorTurnId) {
          const nextUserIdx = res.rows.findIndex((r, idx) => idx > i && r.row?.type === 'USER_INPUT');
          const succTail = res.rows.slice(i + 1, nextUserIdx === -1 ? res.rows.length : nextUserIdx);
          const succEnded = nextUserIdx !== -1 || (isTerminalAgyPlannerAtEnd(succTail) && (typeof pane !== 'string' || !working));
          return {
            turn_id: requestedTurnId,
            turn_state: 'ended',
            predecessor_terminal: true,
            successor_turn_id: successorTurnId,
            successor_state: succEnded ? 'ended' : 'active',
          };
        }
        return { turn_id: requestedTurnId, turn_state: 'unknown' };
      }

      const tail = res.rows.slice(anchorIdx + 1);
      const terminalPlanner = isTerminalAgyPlannerAtEnd(tail);
      if (terminalPlanner && (typeof pane !== 'string' || !working)) {
        return { turn_id: requestedTurnId, turn_state: 'ended' };
      }
      if (idleFooter && !terminalPlanner) {
        return { turn_id: requestedTurnId, turn_state: 'unknown' };
      }
      return { turn_id: requestedTurnId, turn_state: 'active' };
    }

    const users = [];
    for (let i = 0; i < res.rows.length; i++) {
      if (res.rows[i].row?.type === 'USER_INPUT') users.push(i);
    }
    if (users.length === 0) {
      return { turn_id: null, turn_state: 'unknown' };
    }
    const lastUserIdx = users[users.length - 1];
    const lastUser = res.rows[lastUserIdx];
    const claimed = receipts.find(r =>
      (r.disposition === 'accepted' || r.disposition === undefined) &&
      r.transcript_record?.offset === lastUser.offset &&
      r.turn_id
    );
    const effectiveTurnId = claimed?.turn_id || lastUser.row?.turn_id || `agy:${convId}:${lastUser.offset}`;
    const tail = res.rows.slice(lastUserIdx + 1);
    const terminalPlanner = isTerminalAgyPlannerAtEnd(tail);
    if (terminalPlanner && (typeof pane !== 'string' || !working)) {
      return { turn_id: effectiveTurnId, turn_state: 'ended' };
    }
    if (idleFooter && !terminalPlanner) {
      return { turn_id: effectiveTurnId, turn_state: 'unknown' };
    }
    return { turn_id: effectiveTurnId, turn_state: 'active' };
  },
  leadInputCompletion(session, event, state, pane) {
    const evSrc = event?.source_evidence || null;
    if (!evSrc && event?.synthetic !== true) {
      return { turn_id: null, disposition: 'pending', reason: 'unverified_source' };
    }
    if (evSrc) {
      if (evSrc.provider && evSrc.provider !== 'agy') return { turn_id: null, disposition: 'pending', reason: 'provider_mismatch' };
      if (evSrc.session && session?.name && evSrc.session !== session.name) return { turn_id: null, disposition: 'pending', reason: 'session_mismatch' };
      if (evSrc.session_instance && session?.session_instance && evSrc.session_instance !== session.session_instance) return { turn_id: null, disposition: 'pending', reason: 'session_instance_mismatch' };
      if (evSrc.account && session?.account && evSrc.account !== session.account) return { turn_id: null, disposition: 'pending', reason: 'account_mismatch' };
      if (evSrc.pane_generation && session?.pane_generation && evSrc.pane_generation !== session.pane_generation) return { turn_id: null, disposition: 'pending', reason: 'pane_generation_mismatch' };
      const evConv = evSrc.provider_ids?.conversation_id || event?.conversation_id || null;
      if (evConv && session?.agy_conversation_id && evConv !== session.agy_conversation_id) {
        return { turn_id: null, disposition: 'pending', reason: 'conversation_mismatch' };
      }
    }
    if (session && event && !session.agy_conversation_id) {
      if (!bindAgyLaunch(session, event)) {
        return { turn_id: null, disposition: 'pending', reason: 'unbound_launch' };
      }
    }

    const boundFile = session?.source_transcript || null;
    const srcFile = evSrc?.transcript?.path || event?.agy_transcript || null;
    if (boundFile && srcFile && path.resolve(boundFile) !== path.resolve(srcFile)) {
      return { turn_id: null, disposition: 'pending', reason: 'transcript_mismatch' };
    }
    const transcriptFile = boundFile || srcFile;
    const convId = evSrc?.provider_ids?.conversation_id || event?.conversation_id || session?.agy_conversation_id || null;
    let origTurnId = null;
    let hasSuccessor = false;
    let hasTerminalPlannerInTurn = false;
    let hasIntermediateToolCall = false;

    if (transcriptFile) {
      const res = readJsonlComplete(transcriptFile, 0);
      if (!res.ok) return { turn_id: null, disposition: 'pending', reason: 'transcript_unreadable' };
      if (evSrc?.transcript) {
        if (evSrc.transcript.dev !== undefined && (res.dev !== evSrc.transcript.dev || res.ino !== evSrc.transcript.ino)) {
          return { turn_id: null, disposition: 'pending', reason: 'transcript_replaced' };
        }
        const sourceOffset = Number.isInteger(evSrc.transcript.complete_offset) ? evSrc.transcript.complete_offset : res.completeOffset;
        if (res.completeOffset < sourceOffset) {
          return { turn_id: null, disposition: 'pending', reason: 'transcript_truncated' };
        }
        const beforeRows = res.rows.filter(r => r.endOffset <= sourceOffset);
        const afterRows = res.rows.filter(r => r.offset >= sourceOffset);
        let origUser = null;
        if (Number.isInteger(evSrc.transcript.last_user_offset)) {
          origUser = beforeRows.find(r => r.offset === evSrc.transcript.last_user_offset && r.row?.type === 'USER_INPUT') || null;
        } else {
          for (let i = beforeRows.length - 1; i >= 0; i--) {
            if (beforeRows[i].row?.type === 'USER_INPUT') { origUser = beforeRows[i]; break; }
          }
        }
        if (!origUser) return { turn_id: null, disposition: 'pending', reason: 'unmatched_user_coordinate' };
        origTurnId = `agy:${convId || 'unknown'}:${origUser.offset}`;
        for (const rec of Object.values(state?.receipts || {})) {
          if (!rec) continue;
          if (rec.transcript_record?.offset === origUser.offset || (rec.turn_id && rec.turn_id === origTurnId)) {
            if (rec.turn_id) origTurnId = rec.turn_id;
            break;
          }
        }
        const sameTurnOffsets = new Set();
        for (const rec of Object.values(state?.receipts || {})) {
          if (rec && rec.turn_id === origTurnId && Number.isInteger(rec.transcript_record?.offset)) {
            sameTurnOffsets.add(rec.transcript_record.offset);
          }
        }
        hasSuccessor = afterRows.some(r => r.row?.type === 'USER_INPUT' && !sameTurnOffsets.has(r.offset));
        const origUserIdx = res.rows.indexOf(origUser);
        const nextUserIdx = res.rows.findIndex((r, idx) => idx > origUserIdx && r.row?.type === 'USER_INPUT' && !sameTurnOffsets.has(r.offset));
        const origTurnRows = res.rows.slice(origUserIdx + 1, nextUserIdx === -1 ? res.rows.length : nextUserIdx);
        const lastPlanner = [...origTurnRows].reverse().find(item => item.row?.type === 'PLANNER_RESPONSE');
        hasTerminalPlannerInTurn = isTerminalAgyPlannerAtEnd(origTurnRows);
        hasIntermediateToolCall = Boolean(lastPlanner && Array.isArray(lastPlanner.row?.tool_calls) && lastPlanner.row.tool_calls.length > 0);
      } else if (event?.synthetic === true) {
        let origUser = null;
        for (let i = res.rows.length - 1; i >= 0; i--) {
          if (res.rows[i].row?.type === 'USER_INPUT') { origUser = res.rows[i]; break; }
        }
        origTurnId = origUser ? `agy:${convId || 'unknown'}:${origUser.offset}` : (state?.turn_id || state?.active_turn_id || null);
      } else {
        return { turn_id: null, disposition: 'pending', reason: 'unverified_source_transcript' };
      }
    } else if (convId && (event?.type === 'turn-failed' || event?.type === 'limit-hit')) {
      origTurnId = event.turn_id || `agy:${convId}:startup`;
    } else {
      return { turn_id: null, disposition: 'pending', reason: 'no_transcript' };
    }

    const reading = evSrc?.reading ? {
      ...(evSrc.reading.at ? { at: evSrc.reading.at } : {}),
      ...(evSrc.reading.five_hour ? { five_hour: { ...evSrc.reading.five_hour } } : {}),
      ...(evSrc.reading.week ? { week: { ...evSrc.reading.week } } : {}),
      ...(evSrc.reading.account ? { account: evSrc.reading.account } : (evSrc.account ? { account: evSrc.account } : {})),
      ...(evSrc.reading.limited_until ? { limited_until: evSrc.reading.limited_until } : {}),
    } : null;

    if (event?.payload?.continuationActive === true) {
      return {
        turn_id: origTurnId,
        disposition: 'continued',
        conversation_id: convId,
        agy_transcript: transcriptFile,
      };
    }
    if (event?.type === 'turn-failed' || event?.type === 'limit-hit') {
      return {
        turn_id: origTurnId,
        disposition: 'terminal',
        error: event.error || 'unknown',
        conversation_id: convId,
        agy_transcript: transcriptFile,
        ...(reading ? { reading } : {}),
        ...(evSrc?.limited_until ? { limited_until: evSrc.limited_until } : {}),
      };
    }
    const hasReadablePane = typeof pane === 'string' && pane.trim().length > 0;
    const extracted = hasReadablePane ? extractInputBox(pane) : null;
    const hasDraft = Boolean(extracted && !isEmptyOrPlaceholder(extracted.box));
    const paneIdle = hasReadablePane && isIdleFooter(pane, extracted) && !isWorkingPane(pane, extracted);
    const idleProvesEnd = paneIdle && !hasIntermediateToolCall && !(hasDraft && !hasTerminalPlannerInTurn);
    const stableAcceptedIdle = event?.implicit === true && origTurnId && String(state?.stable_idle_turn_id) === String(origTurnId) && Object.values(state?.receipts || {}).some(r => r?.disposition === 'accepted' && String(r.turn_id) === String(origTurnId) && !r.completion && !r.no_completion_due);
    if (event?.type === 'turn-ended' && ((event.payload?.continuationActive === false && (!hasReadablePane || paneIdle)) || event.synthetic === true || hasSuccessor || idleProvesEnd || stableAcceptedIdle)) {
      return {
        turn_id: origTurnId,
        disposition: 'terminal',
        conversation_id: convId,
        agy_transcript: transcriptFile,
        ...(reading ? { reading } : {}),
      };
    }
    return {
      turn_id: origTurnId,
      disposition: 'pending',
      ...(event?.type === 'turn-ended' && event.payload?.continuationActive === false && hasReadablePane && !paneIdle ? { reason: 'pane_not_idle' } : {}),
    };
  },
  loginCommand() { return ['agy']; },
  loginCwd(stateDir) { const dir = path.join(stateDir, 'agy-login'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir; },
  loginPrompt(pane) {
    if (pane.includes('Select login method') && pane.includes('> 1. Google OAuth')) return { step: 'method', keys: ['Enter'] };
    if (pane.includes('Choose your color scheme')) return { step: 'theme', keys: ['Enter'] };
    if (pane.includes('Terms of Service & Data Use')) return { step: 'data', keys: ['Enter', 'Down', 'Right', 'Enter'] };
    if (pane.includes('Do you trust the contents of this project?')) return { step: 'trust', keys: ['Enter'] };
    return null;
  },
  parseLogin(pane) {
    const lines = pane.replace(/\r/g, '').split('\n');
    let url = null;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/https:\/\/accounts\.google\.com\/[^\s]*/);
      if (!m) continue;
      url = m[0];
      if (m.index + m[0].length === lines[i].trimEnd().length) {
        for (let j = i + 1; j < lines.length; j++) {
          const part = lines[j].trim();
          if (!part || !/^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(part)) break;
          url += part;
        }
      }
      if (url === 'https://accounts.google.com/') { url = null; continue; }
      break;
    }
    return url ? { url, code: null, wantsCode: /paste the authorization code/i.test(pane) } : null;
  },
  loginDone(pane) { return pane.includes('? for shortcuts') && !pane.includes('Welcome to Antigravity CLI!') && !onboarding.some(s => pane.includes(s)); },
  versionObservation(r) {
    const match = (r?.stdout || '').trim().match(/^(?:Antigravity )?(.*)$/);
    return match && c.strictSemver(match[1]) ? 'ready' : null;
  },
  loginStatus(dir, probe = c.status) {
    return probe('agy', ['models'], {}, (out, r) => {
      const stdout = out || '', stderr = r.stderr || '';
      const logged_in = r.status === 0 && !/Please sign in/i.test(stdout);
      if (r.status === 1) {
        const lines = `${stdout}\n${stderr}`.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (lines.includes('Error: Please sign in to view available models. Launch the CLI without arguments to sign in.')) {
          return { logged_in: false, login_observation: 'signed_out' };
        }
        return { logged_in: false };
      }
      if (logged_in && !/Please sign in/i.test(stderr)) {
        const modelLine = stdout.split(/\r?\n/).some(line => /^[a-z0-9][a-z0-9._-]*\t\S/.test(line.trim()));
        if (modelLine) return { logged_in: true, login_observation: 'signed_in' };
      }
      return { logged_in };
    });
  },
  seed() {},
};

Object.assign(module.exports, require('../message-start-evidence').createWatch(module.exports, (row, text) => row?.type === 'USER_INPUT' && matchAgyReceiptText(row.content, { text })));
