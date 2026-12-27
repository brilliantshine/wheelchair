'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const c = require('../common');
const usual = () => c.home('CLAUDE_CONFIG_DIR', '.claude');
const loginEnv = dir => dir ? { CLAUDE_CONFIG_DIR: dir } : {};
const { run } = require('../../machine/lib/usage-probe');
const { classify } = require('../../machine/lib/steps');
const closedPort = 'http://127.0.0.1:9';

async function findTranscript(session, dir, { strict = false } = {}) {
  const id = session.cli_session_id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const root = path.join(dir || usual(), 'projects');
  let entries;
  try { entries = await fs.promises.readdir(root, { withFileTypes: true }); }
  catch (error) { if (strict && error.code !== 'ENOENT') throw error; return null; }
  let unreadable;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = path.join(root, entry.name, `${id}.jsonl`);
    try { if ((await fs.promises.stat(file)).isFile()) return file; }
    catch (error) { if (strict && error.code !== 'ENOENT') unreadable ||= error; }
  }
  if (unreadable) throw unreadable;
  return null;
}
function resetTime(text, now) {
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{1,2})(?::(\d{2}))?(am|pm) \(([^)]+)\)$/.exec(text);
  if (!match) throw new Error('invalid reset time');
  const month = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(match[1]);
  const day = +match[2], hour = +match[3] % 12 + (match[5] === 'pm' ? 12 : 0), minute = +(match[4] || 0);
  if (+match[3] < 1 || +match[3] > 12 || minute > 59) throw new Error('invalid reset time');
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: match[6], year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  const start = new Date(now).getTime();
  if (!Number.isFinite(start)) throw new Error('invalid current time');
  for (const year of [new Date(start).getUTCFullYear() - 1, new Date(start).getUTCFullYear(), new Date(start).getUTCFullYear() + 1]) {
    const target = Date.UTC(year, month, day, hour, minute);
    if (new Date(target).getUTCMonth() !== month) continue;
    let instant = target;
    for (let i = 0; i < 3; i++) {
      const parts = Object.fromEntries(fmt.formatToParts(new Date(instant)).map(p => [p.type, p.value]));
      instant += target - Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    }
    const parts = Object.fromEntries(fmt.formatToParts(new Date(instant)).map(p => [p.type, p.value]));
    if (+parts.year === year && +parts.month === month + 1 && +parts.day === day && +parts.hour === hour && +parts.minute === minute && instant >= start && instant - start <= 8 * 86400000) return new Date(instant).toISOString();
  }
  throw new Error('reset time outside expected range');
}
function parseUsage(raw, now = Date.now()) {
  if (typeof raw === 'string') raw = JSON.parse(raw);
  if (raw?.num_turns !== 0 || typeof raw.result !== 'string') throw new Error('invalid Claude usage response');
  let five_hour = null, week = null;
  for (const line of raw.result.split(/\r?\n/)) {
    const [, label, used, details] = /^\s*(Current session|Current week \(all models\)): (\d+(?:\.\d+)?)% used\s*(?:·(.*))?$/.exec(line) || [];
    if (!label) continue;
    const reset = details?.split('·').map(part => part.trim()).find(part => part.startsWith('resets ')), window = { used: +used, resets_at: reset ? resetTime(reset.slice(7).trim(), now) : null };
    if (label === 'Current session') five_hour = window; else week = window;
  }
  if (!five_hour && !week) throw new Error('no usage windows');
  return { five_hour, week, ...([five_hour, week].some(w => w && w.used >= 100) ? { reached: true } : {}) };
}
const DISALLOWED_TOOLS = ['Artifact', 'Workflow', 'ScheduleWakeup', 'SendFeedback', 'ShareOnboardingGuide', 'ReportFindings', 'ListAgents', 'ArtifactComments', 'ArtifactData', 'CronCreate', 'CronDelete', 'CronList', 'RemoteTrigger', 'PushNotification', 'PublishPlugin', 'DesignSync', 'EnterWorktree', 'ExitWorktree', 'EnterPlanMode', 'ExitPlanMode', 'AskUserQuestion', 'EndConversation'];
const lastAside = text => text.split('\n').map(x => x.trim()).filter(Boolean).pop();
const CLAUDE_MODALS = ['Try the new fullscreen renderer?', 'Choose the text style that looks best with your terminal', 'Yes, I accept'];
// Claude says "folder" in a plain checkout and "repository" in a linked worktree.
const TRUST_ROW = /^\s*❯?\s*(?:\d+\.\s*)?Yes, I trust this (?:folder|repository)\b/m;
// The two choices of a trust screen for this checkout alone. Wider grants, such as
// "and my home folder", and any other layout stay with the user.
function trustChoices(pane) {
  const lines = pane.split(/\r?\n/);
  const rows = lines.flatMap((line, index) => {
    const [, pointer, label] = /^\s*(❯)?\s*(?:\d+\.\s*)?(No, exit|Yes, I trust this (?:folder|repository))\s*$/.exec(line) || [];
    return label ? [{ index, selected: !!pointer, yes: label !== 'No, exit' }] : [];
  });
  if (rows.length !== 2 || rows[1].index !== rows[0].index + 1 || rows[0].yes === rows[1].yes
      || rows[0].selected === rows[1].selected) return null;
  // Another choice, or a second line of one of these, would sit right against them.
  const around = [lines[rows[0].index - 1] || '', ...lines.slice(rows[1].index + 1)];
  if (around.some(line => line.trim() && !/^\s*enter to confirm\b/i.test(line))) return null;
  return { selected: rows.find(row => row.yes).selected, move: rows[0].yes ? 'Up' : 'Down' };
}
function claudeTextOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(item => item && ['text', 'input_text', 'output_text'].includes(item.type)).map(item => item.text || '').join('');
}
function normalizeClaudeText(text) {
  return String(text || '')
    .replace(/<pasted_content\s+id=[^>]*>/g, '')
    .replace(/<\/pasted_content\s+id=[^>]*>/g, '')
    .trim();
}
function isClaudePasteIndicator(text) {
  return /\[Pasted text\b[^\]]*\]/i.test(text) || /\[\+\d+ lines?\]/i.test(text);
}
function isClaudeHumanUserRow(row) {
  if (!row || row.type !== 'user' || row.origin?.kind !== 'human' || row.isMeta === true || row.isSynthetic === true) return false;
  const content = row.message?.content;
  if (Array.isArray(content) && content.length > 0 && content.every(p => p?.type === 'tool_result')) return false;
  if (normalizeClaudeText(claudeTextOf(content)).startsWith('<task-notification>')) return false;
  return true;
}
function isClaudeQueuedHumanRow(row) {
  const item = row?.type === 'attachment' ? row.attachment : null;
  return Boolean(item && item.type === 'queued_command' && item.commandMode === 'prompt' && item.origin?.kind === 'human');
}
function claudeInlineQueuedText(row) {
  if (row.attachment?.humanTurn !== true || row.renderedRole !== 'system' || !Array.isArray(row.rendered)) return null;
  for (const part of row.rendered) {
    const reminder = typeof part?.content === 'string' && /^<system-reminder>\n([\s\S]+)\n<\/system-reminder>$/.exec(part.content);
    if (reminder && reminder[1].includes(claudeTextOf(row.attachment.prompt))) return reminder[1];
  }
  return null;
}
function isClaudeInlineRequest(row, text) {
  return row.type === 'api-request-blob' && row.message?.role === 'user' &&
    Array.isArray(row.message.content) && row.message.content.some(part => part?.type === 'text' && part.text === text);
}
function isClaudeMainSessionRow(row, cliSessionId) {
  return Boolean(row && !row.isSidechain && (!row.sessionId || !cliSessionId || row.sessionId === cliSessionId));
}
// How transcript text relates to the receipt: 'exact' (normalized equal), 'expanded'
// (equal only after each expected tab becomes four spaces, which is how Claude's
// transcript records a typed tab) or null. A digest-only receipt matches exactly only.
function claudeReceiptTextMatch(rawText, receipt) {
  const norm = normalizeClaudeText(rawText);
  if (typeof receipt?.text === 'string') {
    if (norm === normalizeClaudeText(receipt.text)) return 'exact';
    return receipt.text.includes('\t') && norm === normalizeClaudeText(receipt.text.replaceAll('\t', '    ')) ? 'expanded' : null;
  }
  const fp = receipt?.text_fingerprint;
  if (typeof fp === 'string' && fp) {
    return crypto.createHash('sha256').update(String(rawText || '')).digest('hex') === fp ||
      crypto.createHash('sha256').update(norm).digest('hex') === fp ? 'exact' : null;
  }
  return null;
}
function matchClaudeReceiptText(rawText, receipt) {
  return claudeReceiptTextMatch(rawText, receipt) !== null;
}
function isClaudeQueuedDiscardRow(row, receipt, queueItem, allRows) {
  const item = row?.type === 'attachment' ? row.attachment : null;
  if (!item) return false;
  const isDiscardType = ['queued_command_removed', 'queued_command_discarded', 'queued_command_cancelled'].includes(item.type) ||
    (item.type === 'queued_command' && (item.removed === true || item.discarded === true));
  if (!isDiscardType) return false;
  const qId = queueItem?.row?.attachment?.id || queueItem?.row?.attachment?.queued_command_id || queueItem?.row?.uuid || null;
  const dId = item.queued_command_id || item.sourceQueuedCommandId || item.attachment_id || item.id || row?.queued_command_id || null;
  if (qId && dId) {
    if (qId !== dId) return false;
    if (item.prompt !== undefined && !matchClaudeReceiptText(claudeTextOf(item.prompt), receipt)) return false;
    return true;
  }
  if (item.prompt === undefined) return false;
  if (!matchClaudeReceiptText(claudeTextOf(item.prompt), receipt)) return false;
  if (Array.isArray(allRows) && queueItem) {
    const competingQueued = allRows.filter(r =>
      r.offset !== queueItem.offset &&
      isClaudeQueuedHumanRow(r.row) &&
      matchClaudeReceiptText(claudeTextOf(r.row.attachment.prompt), receipt)
    );
    if (competingQueued.length > 0) return false;
  }
  return true;
}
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
function claudePromptDetails(pane) {
  if (typeof pane !== 'string') return null;
  const hasQuestion = /(?:Do you want to proceed\?|Run this command\?|Allow\b[^\n]*\?|Would you like to\b[^\n]*\?)/i.test(pane);
  if (!hasQuestion) return null;
  const lines = pane.split('\n');
  const optionRe = /^\s*(❯\s*)?(\d+\.\s+.+?)\s*$/;
  let hasOption = false;
  let actionLine = null;
  let selectedAction = null;
  for (let i = 0; i < lines.length; i++) {
    const m = optionRe.exec(lines[i]);
    if (!m) continue;
    hasOption = true;
    if (m[1]) {
      actionLine = i;
      selectedAction = m[2].trim();
      break;
    }
  }
  if (!hasOption) return null;
  const actionVisible = actionLine !== null;
  return {
    recognized: true,
    scope: 'permission_prompt',
    action: selectedAction,
    action_visible: actionVisible,
    ...(actionVisible ? { action_line: actionLine } : {}),
    content_text: pane.trim(),
    action_keys: actionVisible ? ['Enter', 'C-m', 'Up', 'Down', 'Escape', 'Tab'] : ['Up', 'Down', 'Escape', 'Tab'],
  };
}
function extractClaudeComposer(pane) {
  if (typeof pane !== 'string') return null;
  const lines = pane.split('\n');
  let promptIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*❯(?:\s|$)/.test(lines[i])) { promptIdx = i; break; }
  }
  if (promptIdx === -1) return null;
  let topRule = -1, bottomRule = -1;
  for (let i = promptIdx - 1; i >= 0; i--) {
    if (/^─{10,}\s*$/.test(lines[i].trimEnd())) { topRule = i; break; }
  }
  for (let i = promptIdx + 1; i < lines.length; i++) {
    if (/^─{10,}\s*$/.test(lines[i].trimEnd())) { bottomRule = i; break; }
  }
  if (bottomRule !== -1) {
    const startIdx = topRule !== -1 ? topRule + 1 : promptIdx;
    const boxLines = lines.slice(startIdx, bottomRule);
    boxLines[0] = boxLines[0].replace(/^\s*❯\s?/, '');
    const footer = lines.slice(bottomRule + 1).join('\n');
    const hasFooter = /(?:auto mode on|bypass permissions on|\? for shortcuts)/i.test(footer);
    const wrappedPaste = hasFooter && boxLines.length > 1 &&
      boxLines.slice(1).every(line => line.trim().length > 0 && !/^\s*❯/.test(line))
      ? boxLines.map(line => line.trim()).join(' ') : undefined;
    return { text: boxLines.join('\n').trim(), footer, ...(wrappedPaste !== undefined ? { wrappedPaste } : {}) };
  }
  return { text: lines[promptIdx].replace(/^\s*❯\s?/, '').trim(), footer: lines.slice(promptIdx + 1).join('\n') };
}
function hasClaudeModal(pane) {
  return typeof pane === 'string' && (CLAUDE_MODALS.some(s => pane.includes(s)) || TRUST_ROW.test(pane) || (pane.includes('Security notes:') && pane.includes('Press Enter to continue')));
}
async function findBoundTranscript(session, findTranscriptFn) {
  if (session?.source_transcript && fs.existsSync(session.source_transcript)) return session.source_transcript;
  if (!session?.cli_session_id) return null;
  return findTranscriptFn(session, session.account_dir);
}
function isPathWithinDir(childPath, parentDir) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(childPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}
function collectClaimedClaudeOffsets(session, selfId) {
  const userOffsets = new Set();
  const queuedOffsets = new Set();
  for (const other of Object.values(session?.lead_input?.receipts || {})) {
    if (!other || (selfId && other.id === selfId)) continue;
    const tr = other.transcript_record;
    if (!tr || typeof tr !== 'object') continue;
    if (tr.type === 'user' && Number.isInteger(tr.offset)) userOffsets.add(tr.offset);
    if (tr.type === 'queued_command') {
      if (Number.isInteger(tr.queued_offset)) queuedOffsets.add(tr.queued_offset);
      if (Number.isInteger(tr.offset)) queuedOffsets.add(tr.offset);
    }
    if (Number.isInteger(tr.queued_offset)) queuedOffsets.add(tr.queued_offset);
  }
  return { userOffsets, queuedOffsets };
}
function isLinkedQueuedConsumption(queueItem, candidateRow, boundary) {
  if (candidateRow?.sessionId && boundary?.cli_session_id && candidateRow.sessionId !== boundary.cli_session_id) {
    return false;
  }
  const qId = queueItem?.row?.attachment?.id || queueItem?.row?.attachment?.queued_command_id || queueItem?.row?.uuid || null;
  const cQId = candidateRow?.queued_command_id || candidateRow?.sourceQueuedCommandId || candidateRow?.origin?.queued_command_id || candidateRow?.attachment_id || null;
  if (qId && cQId) return qId === cQId;
  return true;
}
function hasPositiveQueuedLink(queueItem, candidateRow) {
  const qId = queueItem?.row?.attachment?.id || queueItem?.row?.attachment?.queued_command_id || queueItem?.row?.uuid || null;
  const cQId = candidateRow?.queued_command_id || candidateRow?.sourceQueuedCommandId || candidateRow?.origin?.queued_command_id || candidateRow?.attachment_id || null;
  return Boolean(qId && cQId && qId === cQId);
}
function isClaudeSameRunSteerRow(row, intendedTurnId) {
  if (!row || !intendedTurnId) return false;
  if (row.target_turn_id && row.target_turn_id !== intendedTurnId) return false;
  if (row.intended_turn_id && row.intended_turn_id !== intendedTurnId) return false;
  if (row.turn_id && row.turn_id !== intendedTurnId) return false;
  return row.steering === true || row.same_turn === true || row.parentUuid === intendedTurnId;
}
function isClaudeFinalAssistant(row) {
  return ['end_turn', 'stop_sequence'].includes(row.message?.stop_reason) &&
    !(Array.isArray(row.message.content) && row.message.content.some(part => part?.type === 'tool_use'));
}
function isClaudeToolResult(row) {
  return row.type === 'user' && Array.isArray(row.message?.content) &&
    row.message.content.some(part => part?.type === 'tool_result');
}
function isClaudeTerminalMarker(row) {
  return row.type === 'system' && ['turn_duration', 'interrupted'].includes(row.subtype);
}
function isClaudeStopMarker(row) {
  return row && (isClaudeTerminalMarker(row) || (row.type === 'system' && row.subtype === 'stop_hook_summary'));
}
function hasSameRunClaudeContinuation(rows, crossedStop) {
  for (const item of rows) {
    const row = item?.row;
    if (!row) continue;
    if (isClaudeStopMarker(row)) crossedStop = true;
    // Claude can invoke Stop before writing the final assistant output to JSONL.
    if (row.type === 'assistant' && (crossedStop || !isClaudeFinalAssistant(row))) return true;
    if (row.type === 'progress' || isClaudeToolResult(row)) return true;
  }
  return false;
}
function claudeTurnEndedInRows(rows, { includeStopSummary = false } = {}) {
  let ended = false;
  for (const item of rows) {
    const row = item.row;
    if (!row) continue;
    if (row.type === 'assistant') ended = isClaudeFinalAssistant(row);
    else if (row.type === 'progress' || isClaudeToolResult(row)) ended = false;
    else if (isClaudeTerminalMarker(row) ||
        (includeStopSummary && row.type === 'system' && row.subtype === 'stop_hook_summary' && row.preventedContinuation === false)) ended = true;
  }
  return ended;
}
function projectServers(session, context) {
    const replacements = context.replaceEntries || {};
    const loadedNames = context.tools && context.mcp ? Object.keys(context.mcp.servers).filter(name => !Object.hasOwn(replacements, name) || replacements[name] !== null) : [];
    const replacedNames = loadedNames.filter(name => Object.hasOwn(replacements, name) && replacements[name] != null);
    const extras = context.tools ? context.extraServers || [] : [];
    const configEntries = session.primary_worktree
      ? [...loadedNames.map(name => [name, Object.hasOwn(replacements, name) ? replacements[name] : context.mcp.servers[name]]), ...extras.map(({ name, entry }) => [name, entry])].map(([name, entry]) => [name, entry.command ? { ...entry, command: 'sh', args: ['-c', 'cd "$1" && shift && exec "$@"', 'wheelchair-mcp', session.primary_worktree, entry.command.includes('/') && !path.isAbsolute(entry.command) ? path.resolve(session.primary_worktree, entry.command) : entry.command, ...(entry.args || [])] } : entry])
      : [...replacedNames.map(name => [name, replacements[name]]), ...extras.map(({ name, entry }) => [name, entry])];
    return { replacements, loadedNames, replacedNames, extras, configEntries };
}
module.exports = {
  native: require('./native'),
  signInEnv: ['ANTHROPIC_', 'CLAUDE_'],
  nativeServers(session, context, { version, removed } = {}) {
    const all = projectServers(session, context);
    const entries = [...all.loadedNames.map(name => [name, Object.hasOwn(all.replacements, name) ? all.replacements[name] : context.mcp.servers[name]]), ...all.extras.map(({ name, entry }) => [name, entry])];
    const rows = [...c.loadedTools(all.loadedNames, context.mcp, context.mount, all.replacements), ...all.extras.map(extra => ({ name: extra.name, windows: !!extra.windows, wrapped: !!extra.wrapped, unity: !!extra.unity }))];
    const floor = c.nativeServerFloor(rows, version, require('./manifest').serverMinVersion, 'Claude');
    if (floor) return floor;
    const warnings = [], accepted = [], loaded = [];
    entries.forEach(([name, entry], i) => {
      const variable = c.removedServerName(entry, removed);
      if (variable) warnings.push({ names: [name], text: `tool ${name}: left out because it references removed environment variable ${variable}` });
      else { accepted.push([name, entry]); loaded.push(rows[i]); }
    });
    const names = c.nativeServerAliases(accepted.map(([name]) => name));
    const servers = Object.fromEntries(accepted.map(([name, entry], i) => [names[i], session.primary_worktree && entry.command ? { ...entry, command: 'sh', args: ['-c', 'cd "$1" && shift && exec "$@"', 'wheelchair-mcp', session.primary_worktree, entry.command.includes('/') && !path.isAbsolute(entry.command) ? path.resolve(session.primary_worktree, entry.command) : entry.command, ...(entry.args || [])] } : entry]));
    return { servers: names.length ? servers : null, names, loaded, warnings };
  },

  nativeIdentity: conversation => ({ cli_session_id: conversation }),
  messageStartRecoverDraftMismatch: true,
  tmpEnv(dir) { return dir ? { CLAUDE_CODE_TMPDIR: path.join(dir, 'claude-tmp') } : {}; },
  stylePreviewArgv: model => ['-p', '--model', model, '--permission-mode', 'dontAsk'],
  disableProjectServers(built, dropped) { if (dropped?.length) built.settings.disabledMcpjsonServers = [...(built.settings.disabledMcpjsonServers || []), ...dropped]; },
  asideModel: /^[A-Za-z0-9._:\[\]-]+$/,
  asideNewId: true,
  asideResult(i, r) {
        let obj = {}; try { obj = JSON.parse(r.out); } catch {}
        const limit = /rate_limit/i.test(JSON.stringify(obj) + r.err) || obj.api_error_status === 429;
        return r.code === 0 && obj.is_error === false ? { state: 'ok', reply: obj.result, conversation_id: i.mode === 'fork' ? i.new_id : i.from, limit } : { state: 'failed', error: obj.result || obj.error?.message || obj.error || lastAside(r.err) || `claude exited ${r.code}`, limit };
  },
  stepVocabulary: c.stepVocabularies.claudeStyle,
  loginEnv, usual, parseUsage,
  usageProbe(dir, options = {}) { return run('claude', ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '', '--settings', JSON.stringify({ env: { ANTHROPIC_BASE_URL: closedPort } })], { ...options, env: { ...process.env, ...loginEnv(dir), ANTHROPIC_BASE_URL: closedPort }, parse: parseUsage }); },
  asideArgv(input, context) { return ['claude', '-p', '--output-format', 'json', '--model', input.model, ...(input.effort ? ['--effort', input.effort] : []), ...(input.access === 'full' ? ['--permission-mode', 'bypassPermissions'] : ['--permission-mode', 'dontAsk', '--tools', 'Read,Grep,Glob']), '--strict-mcp-config', '--system-prompt-snapshot', 'off', '--append-system-prompt', context.prompt, '--resume', input.from, ...(input.mode === 'fork' ? ['--fork-session', '--session-id', input.new_id] : [])]; },
  loginCommand() { return ['claude', 'auth', 'login']; },
  parseLogin(pane) {
    const joined = pane.replace(/\r/g, '').replace(/\n(?=\S)(?!Paste code)/gi, '');
    const url = joined.match(/https:\/\/(?:claude\.(?:ai|com)|console\.anthropic\.com)\/[^\s]+/)?.[0] || null;
    return url ? { url, code: null, wantsCode: /paste code here if prompted/i.test(pane) } : null;
  },
  loginPrompt(pane) { return /(?:login method|account type)/i.test(pane) && /(?:Claude (?:Pro|subscription)|subscription)/i.test(pane) ? ['Enter'] : null; },
  command(input, session, worktree, context) {
    const settingsPath = path.join(context.stateDir, 'settings', `${session.name}.json`);
    const hook = `${c.quote(path.join(c.root, 'machine', 'hook.sh'))} claude ${c.quote(session.name)}`;
    const entry = () => [{ hooks: [{ type: 'command', command: hook }] }];
    const toolEntry = () => [{ matcher: '*', hooks: [{ type: 'command', command: hook, async: true }] }];
    // Stamp start and stop in hook order, even if a spooled event reaches the hub later.
    const settings = { cleanupPeriodDays: 30, promptSuggestionEnabled: false, ...(session.permission_mode === 'bypass' ? { skipDangerousModePermissionPrompt: true } : {}), hooks: { Stop: entry(), Notification: entry(), StopFailure: entry(), PreToolUse: toolEntry(), PostToolUse: toolEntry(), PostToolUseFailure: toolEntry(), SubagentStart: entry(), SubagentStop: entry() }, statusLine: { type: 'command', command: `${c.quote(path.join(c.root, 'machine', 'statusline.sh'))} claude ${c.quote(session.name)}` } };
    const { replacements, loadedNames, extras, configEntries } = projectServers(session, context);
    const mcpPath = path.join(context.stateDir, 'settings', `${session.name}.mcp.json`);
    if (session.primary_worktree && context.mcp?.names.length) settings.disabledMcpjsonServers = context.mcp.names;
    else if (context.mcp?.names.length) {
      const rejected = context.tools ? context.mcp.names.filter(name => !Object.hasOwn(context.mcp.servers, name)) : context.mcp.names;
      for (const name of context.mcp.names) if (context.tools && Object.hasOwn(context.mcp.servers, name) && Object.hasOwn(replacements, name)) rejected.push(name);
      if (rejected.length) settings.disabledMcpjsonServers = rejected;
      if (context.tools && Object.keys(context.mcp.servers).length) settings.enableAllProjectMcpServers = true;
    }
    return { loaded: [...c.loadedTools(loadedNames, context.mcp, context.mount, replacements), ...extras.map(extra => ({ name: extra.name, windows: !!extra.windows, wrapped: !!extra.wrapped, unity: !!extra.unity }))], ...(configEntries.length ? { mcpConfig: { path: mcpPath, data: { mcpServers: Object.fromEntries(configEntries) } } } : {}), settingsPath, settings, argv: ['claude', ...(Number.isInteger(session.compaction_limit) ? ['--autocompact', String(session.compaction_limit)] : []), context.resume ? '--resume' : '--session-id', session.cli_session_id, '--settings', settingsPath, ...((session.project_lead === true || session.project_lead_helper === true) ? ['--setting-sources', 'user', '--strict-mcp-config'] : []), ...(configEntries.length ? ['--mcp-config', mcpPath] : []), '--permission-mode', session.permission_mode === 'bypass' ? 'bypassPermissions' : (session.project_lead_helper === true ? 'dontAsk' : 'auto'), ...(session.project_lead_helper === true ? ['--tools', 'Read,Grep,Glob,WebFetch,WebSearch'] : []), ...(input.model ? ['--model', input.model] : []), ...(session.effort ? ['--effort', session.effort] : []), '--append-system-prompt-file', context.promptPath, '--disallowedTools', DISALLOWED_TOOLS.join(',')] };
  },
  firstMessage(input) { return input.brief || input.first_message || ''; },
  readyText(session, pane) { const modeReady = session.permission_mode === 'bypass' ? pane.includes('bypass permissions on') : (session.project_lead_helper === true ? /dont ?ask/i.test(pane) : pane.includes('auto mode on')); return !pane.includes('Choose the text style that looks best with your terminal') && !pane.includes('Press Enter to continue') && !TRUST_ROW.test(pane) && !pane.includes('No, exit') && !pane.includes('Yes, I accept') && modeReady && /(^|\n).*❯\s/m.test(pane); },
  // First-run screens on an account whose config lost its onboarding flag: the theme picker
  // and the security notes take Enter (the default). Trust moves to Yes first and is confirmed
  // on a later poll, once the screen shows Yes selected. Bypass defaults to "No, exit".
  answerPrompts(session, pane) {
    if (pane.includes('Try the new fullscreen renderer?')) return { step: 'renderer', keys: ['Down', 'Enter'] };
    if (pane.includes('Choose the text style that looks best with your terminal')) return { step: 'theme', keys: ['Enter'] };
    if (pane.includes('Security notes:') && pane.includes('Press Enter to continue')) return { step: 'notes', keys: ['Enter'] };
    const trust = trustChoices(pane);
    if (trust) return trust.selected ? { step: 'trust', keys: ['Enter'] } : { step: 'trust-select', keys: [trust.move] };
    if (session.permission_mode === 'bypass' && pane.includes('Yes, I accept')) return { step: 'bypass', keys: ['Down', 'Enter'] };
    return null;
  },
  findTranscript,
  async findArchiveTranscript(session, dir) { return findTranscript(session, dir, { strict: true }); },
  hookEvent(raw) {
    if (raw.hook_event_name === 'SubagentStart' || raw.hook_event_name === 'SubagentStop') {
      const payload = module.exports.internalAgentHook({
        child_id: raw.agent_id,
        label: raw.agent_type,
        state: raw.hook_event_name === 'SubagentStart' ? 'working' : 'finished',
        at: new Date().toISOString(),
      });
      return payload ? { type: 'internal_agent', payload } : null;
    }
    if (['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].includes(raw.hook_event_name)) {
      if (!raw.tool_use_id) return null;
      const id = raw.tool_use_id, now = new Date().toISOString();
      if (raw.hook_event_name === 'PreToolUse') return { type: 'step', phase: 'start', step: { id, ...classify('claude', raw.tool_name, raw.tool_input, { cwd: raw.cwd }), started_at: now } };
      return { type: 'step', phase: 'end', step: { id, ended_at: now, failed: raw.hook_event_name === 'PostToolUseFailure', clean: true } };
    }
    if (raw.hook_event_name === 'Stop') return { type: 'turn-ended', transcript_path: raw.transcript_path, payload: raw };
    if (raw.hook_event_name === 'Notification' && raw.notification_type === 'permission_prompt') return { type: 'prompt', notification_type: raw.notification_type, payload: raw };
    if (raw.hook_event_name === 'StopFailure') return { type: raw.error === 'rate_limit' || raw.error_type === 'rate_limit' ? 'limit-hit' : 'turn-failed', error: raw.error || raw.error_type || 'unknown', transcript_path: raw.transcript_path, payload: raw };
    const events = [];
    if (raw.rate_limits) events.push({ type: 'usage-source', payload: { rate_limits: raw.rate_limits } });
    if (typeof raw.context_window?.used_percentage === 'number') events.push({ type: 'context', context: { percent: raw.context_window.used_percentage, at: new Date().toISOString() } });
    return events.length ? events : null;
  },
  internalAgentHook(input) {
    if (!input || typeof input.child_id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(input.child_id) ||
        !['working', 'finished'].includes(input.state) || typeof input.at !== 'string') return null;
    const time = Date.parse(input.at);
    if (!Number.isFinite(time)) return null;
    const label = typeof input.label === 'string' && /^[a-zA-Z0-9_.: -]{1,60}$/.test(input.label) ? input.label : null;
    return { child_id: input.child_id, ...(label ? { label } : {}), state: input.state, at: new Date(time).toISOString() };
  },
  usageFrom(raw) { if (!raw?.rate_limits) return null; const window = w => w && typeof w.used_percentage === 'number' ? { used: w.used_percentage, resets_at: c.iso(w.resets_at) } : null; const five_hour = window(raw.rate_limits.five_hour), week = window(raw.rate_limits.seven_day); return five_hour || week ? { at: new Date().toISOString(), five_hour, week } : null; },
  versionObservation(r) {
    const match = (r?.stdout || '').trim().match(/^(.*) \(Claude Code\)$/);
    return match && c.strictSemver(match[1]) ? 'ready' : null;
  },
  loginStatus(dir, probe = c.status) {
    return probe('claude', ['auth', 'status'], loginEnv(dir), (out, r) => {
      const data = JSON.parse(out);
      if (typeof data?.loggedIn !== 'boolean') return { logged_in: false };
      if (r.status === 0 && data.loggedIn) return { logged_in: true, login_observation: 'signed_in' };
      if ((r.status === 0 || r.status === 1) && data.loggedIn === false) return { logged_in: false, login_observation: 'signed_out' };
      return { logged_in: false };
    });
  },
  seed(dir, id) { c.seed(dir, usual(), 'CLAUDE.md', 'claude', id); },
  leadInputComposer(session, pane) {
    if (typeof pane !== 'string') return { focused: false, empty: false };
    if (hasClaudeModal(pane) || claudePromptDetails(pane)) return { focused: false, empty: false };
    const extracted = extractClaudeComposer(pane);
    if (!extracted) return { focused: false, empty: false };
    if (!extracted.text) return { focused: true, empty: true };
    if (isClaudePasteIndicator(extracted.text)) return { focused: true, empty: false, pasteIndicator: true, paste_text: extracted.text };
    return { focused: true, empty: false, draft: extracted.text, ...(extracted.wrappedPaste !== undefined ? { wrappedPaste: extracted.wrappedPaste } : {}) };
  },
  observeTerminalState(session, pane) {
    const composerState = module.exports.leadInputComposer(session, pane);
    const extracted = extractClaudeComposer(pane);
    const prompt = claudePromptDetails(pane);
    const modal = hasClaudeModal(pane);
    const focus = prompt ? 'prompt' : (modal ? 'modal' : (composerState.focused ? 'composer' : 'unknown'));
    const working = typeof pane === 'string' && /(?:esc|ctrl\+c) to interrupt/i.test(pane);
    const idleFooter = typeof pane === 'string' && !working && !prompt && !modal && (pane.includes('auto mode on') || pane.includes('bypass permissions on') || pane.includes('? for shortcuts'));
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
        idle_footer: idleFooter,
      },
      ...(working ? { run: { active: true } } : {}),
    };
  },
  // True only when the Stop's own prompt identity is proven to belong to an earlier human turn of the
  // bound transcript and a different, newer human turn follows it. Anything missing or ambiguous is false.
  async stopIsFromEarlierTurn(session, event) {
    const raw = event?.payload;
    const promptId = typeof raw?.prompt_id === 'string' && raw.prompt_id ? raw.prompt_id : null;
    if (!promptId) return false;
    if (raw.session_id && session?.cli_session_id && raw.session_id !== session.cli_session_id) return false;
    const file = await findBoundTranscript(session, module.exports.findTranscript);
    if (!file) return false;
    const stopPath = event.transcript_path || raw.transcript_path;
    if (stopPath && path.resolve(stopPath) !== path.resolve(file)) return false;
    const res = readJsonlComplete(file, 0);
    if (!res.ok) return false;
    const ids = row => [row.promptId, row.turnPromptId].filter(id => typeof id === 'string' && id);
    const humans = res.rows.filter(r => isClaudeHumanUserRow(r.row));
    const matching = humans.filter(h => ids(h.row).includes(promptId));
    if (matching.length !== 1) return false;
    const turnId = matching[0].row.uuid || null;
    return humans.some(h => h.offset > matching[0].offset && ids(h.row).length > 0 && !ids(h.row).includes(promptId) && !isClaudeSameRunSteerRow(h.row, turnId));
  },
  async idleTurnState(session, pane) {
    if (!session.lead_input?.enrolled) return { state: 'unknown' };
    const receipts = Object.values(session.lead_input.receipts || {});
    const unresolved = receipts.filter(rec => rec?.disposition === 'accepted' && !rec.completion && !rec.no_completion_due);
    if (!unresolved.length) return { state: 'unknown' };
    const obs = module.exports.observeTerminalState(session, pane);
    if (obs.run?.active) return { state: 'busy' };
    if (obs.focus !== 'composer' || !obs.composer?.idle_footer) return { state: 'unknown' };
    const file = await findBoundTranscript(session, module.exports.findTranscript);
    if (!file) return { state: 'unknown' };
    const res = readJsonlComplete(file);
    if (!res.ok || res.completeOffset !== res.size) return { state: 'unknown' };
    for (const receipt of unresolved) {
      const { turn_id: turnId, boundary, transcript_record: record } = receipt;
      if (!turnId || !boundary || boundary.file !== file || boundary.dev !== res.dev || boundary.ino !== res.ino ||
          receipt.pane_generation !== (session.pane_generation || 1) || receipt.session_instance !== session.session_instance ||
          (session.account && receipt.account !== session.account)) continue;
      const humanIdx = res.rows.findIndex(item =>
        item.offset === record?.offset && isClaudeHumanUserRow(item.row) && (!record.uuid || item.row.uuid === record.uuid));
      if (humanIdx < 0) continue;
      const human = res.rows[humanIdx];
      const steerOffsets = new Set(receipts.filter(rec => rec?.turn_id === turnId && rec.intent === 'send_now')
        .map(rec => rec.transcript_record?.offset));
      const tail = res.rows.slice(humanIdx + 1);
      const nextHuman = tail.findIndex(item =>
        isClaudeHumanUserRow(item.row) && !steerOffsets.has(item.offset) && !isClaudeSameRunSteerRow(item.row, turnId));
      if (nextHuman < 0 && session.lead_input.active_turn_id && session.lead_input.active_turn_id !== turnId) continue;
      if (!claudeTurnEndedInRows(nextHuman < 0 ? tail : tail.slice(0, nextHuman))) continue;
      return {
        state: 'idle-finished',
        event: {
          type: 'turn-ended',
          turn_id: turnId,
          transcript_path: file,
          synthetic: true,
          implicit: true,
          source_evidence: {
            provider: 'claude',
            session: session.name,
            session_instance: session.session_instance,
            account: session.account,
            pane_generation: session.pane_generation,
            transcript: {
              path: file, dev: res.dev, ino: res.ino,
              complete_offset: nextHuman < 0 ? res.completeOffset : tail[nextHuman].offset,
              last_user_offset: human.offset, last_user_uuid: human.row.uuid,
            },
          },
        },
      };
    }
    return { state: 'unknown' };
  },
  async leadInputBoundary(session) {
    if (!session?.cli_session_id) return null;
    const file = await findBoundTranscript(session, module.exports.findTranscript);
    if (file) {
      const res = readJsonlComplete(file, 0);
      if (!res.ok) return null;
      return {
        kind: 'file',
        cli: 'claude',
        cli_session_id: session.cli_session_id,
        file,
        dev: res.dev,
        ino: res.ino,
        offset: res.completeOffset,
        account: session.account || null,
        worktree: session.worktree || session.primary_worktree || null,
      };
    }
    const worktree = session.worktree || session.primary_worktree || null;
    const account = session.account || null;
    if (session.cli_session_id && worktree && (account || session.account_dir)) {
      return {
        kind: 'absent',
        cli: 'claude',
        cli_session_id: session.cli_session_id,
        account,
        account_dir: session.account_dir || null,
        worktree,
      };
    }
    return null;
  },
  async leadInputEvidence(session, receipt, pane) {
    let boundary = receipt?.boundary;
    if (!boundary) return { disposition: 'pending' };
    let boundaryTransitioned = false;
    if (boundary.kind === 'absent') {
      const file = await module.exports.findTranscript({ cli_session_id: boundary.cli_session_id }, boundary.account_dir || session?.account_dir);
      if (!file) return { disposition: 'pending' };
      try {
        const stat = fs.statSync(file);
        boundary = {
          kind: 'file',
          cli: 'claude',
          cli_session_id: boundary.cli_session_id,
          file,
          dev: stat.dev,
          ino: stat.ino,
          offset: 0,
          account: boundary.account || session?.account || null,
          worktree: boundary.worktree || session?.worktree || session?.primary_worktree || null,
        };
        boundaryTransitioned = true;
      } catch {
        return { disposition: 'pending' };
      }
    }
    if (!boundary.file) return { disposition: 'pending' };
    if (boundary.cli_session_id && session?.cli_session_id && boundary.cli_session_id !== session.cli_session_id) return { disposition: 'pending' };
    if (boundary.account && session?.account && boundary.account !== session.account) return { disposition: 'pending' };
    const res = readJsonlComplete(boundary.file, boundary.offset || 0);
    if (!res.ok || res.dev !== boundary.dev || res.ino !== boundary.ino) return { disposition: 'pending' };
    const { userOffsets: claimedUserOffsets, queuedOffsets: claimedQueuedOffsets } = collectClaimedClaudeOffsets(session, receipt?.id);
    const intendedTurnId = receipt.intended_turn_id || receipt.turn_id || null;

    const resolveQueued = (queueIdx) => {
      const item = res.rows[queueIdx];
      const qId = item.row?.attachment?.id || item.row?.attachment?.queued_command_id || item.row?.uuid || null;
      const tail = res.rows.slice(queueIdx + 1);
      const discardIdx = tail.findIndex(r =>
        (receipt.kind !== 'follow_update' || isClaudeMainSessionRow(r.row, boundary.cli_session_id)) &&
        isClaudeQueuedDiscardRow(r.row, receipt, item, res.rows));
      const queuedRecord = { offset: item.offset, end_offset: item.endOffset, ...(qId ? { queued_id: qId } : {}), type: 'queued_command' };
      const inlineText = claudeInlineQueuedText(item.row);
      if (inlineText && isClaudeMainSessionRow(item.row, boundary.cli_session_id)) {
        const sameSession = tail.filter(r => isClaudeMainSessionRow(r.row, boundary.cli_session_id));
        // Request blobs can include earlier context. Only match before this turn
        // ends or the command is discarded, while this attachment can be consumed.
        const inlineEnd = sameSession.findIndex(r => isClaudeHumanUserRow(r.row) || isClaudeTerminalMarker(r.row)
          || (discardIdx !== -1 && r.offset >= tail[discardIdx].offset));
        const candidates = inlineEnd === -1 ? sameSession : sameSession.slice(0, inlineEnd);
        const consumed = candidates.find(r => isClaudeInlineRequest(r.row, inlineText));
        if (consumed) {
          const isOrigin = r => isClaudeMainSessionRow(r.row, boundary.cli_session_id) && isClaudeHumanUserRow(r.row)
            && r.row.same_turn !== true && r.row.steering !== true;
          let origin = res.rows.slice(0, queueIdx).findLast(isOrigin);
          if (!origin && boundary.offset > 0) {
            const earlier = readJsonlComplete(boundary.file);
            if (earlier.ok && earlier.dev === boundary.dev && earlier.ino === boundary.ino) {
              origin = earlier.rows.findLast(r => r.offset < item.offset && isOrigin(r));
            }
          }
          if (origin) {
            const turnId = origin.row.uuid || origin.row.message?.id || `claude:${boundary.cli_session_id}:${origin.offset}`;
            const afterConsume = sameSession.filter(r => r.offset > consumed.offset);
            const successor = afterConsume.findIndex(r => isClaudeHumanUserRow(r.row) && !isClaudeSameRunSteerRow(r.row, turnId));
            const ended = successor !== -1 || (
              !module.exports.observeTerminalState(session, pane).run?.active &&
              claudeTurnEndedInRows(afterConsume, { includeStopSummary: true })
            );
            return {
              disposition: 'accepted',
              turn_id: turnId,
              turn_state: ended ? 'ended' : 'active',
              same_turn: true,
              queued: true,
              transcript_record: { ...queuedRecord, uuid: item.row.uuid || null, inline_request_offset: consumed.offset },
              ...(boundaryTransitioned ? { boundary } : {}),
            };
          }
        }
      }
      const plausible = [];
      for (let idx = 0; idx < tail.length; idx++) {
        const r = tail[idx];
        if (!isClaudeHumanUserRow(r.row)) continue;
        if (claimedUserOffsets.has(r.offset)) continue;
        if (!matchClaudeReceiptText(claudeTextOf(r.row.message?.content), receipt)) continue;
        if (!isLinkedQueuedConsumption(item, r.row, boundary)) continue;
        plausible.push({ idx, r });
      }
      let chosen = null;
      if (plausible.length === 1) {
        chosen = plausible[0];
      } else if (plausible.length > 1) {
        const positivelyLinked = plausible.filter(p => hasPositiveQueuedLink(item, p.r.row));
        if (positivelyLinked.length === 1) {
          chosen = positivelyLinked[0];
        }
      }
      if (chosen && (discardIdx === -1 || chosen.idx < discardIdx)) {
        const consuming = chosen.r;
        const consumingIdx = chosen.idx;
        const afterConsume = tail.slice(consumingIdx + 1);
        const nextHumanIdx = afterConsume.findIndex(r => isClaudeHumanUserRow(r.row) && !isClaudeSameRunSteerRow(r.row, intendedTurnId));
        const turnRows = nextHumanIdx === -1 ? afterConsume : afterConsume.slice(0, nextHumanIdx);
        const ended = nextHumanIdx !== -1 || claudeTurnEndedInRows(turnRows);
        const isSameRunSteer = receipt.intent === 'send_now' && isClaudeSameRunSteerRow(consuming.row, intendedTurnId);
        const turnId = isSameRunSteer
          ? intendedTurnId
          : (consuming.row.uuid || consuming.row.message?.id || `claude:${boundary.cli_session_id}:${consuming.offset}`);
        return {
          disposition: 'accepted',
          turn_id: turnId,
          turn_state: ended ? 'ended' : 'active',
          ...(isSameRunSteer ? { same_turn: true } : {}),
          queued: true,
          transcript_record: { offset: consuming.offset, end_offset: consuming.endOffset, queued_offset: item.offset, ...(qId ? { queued_id: qId } : {}), uuid: consuming.row.uuid || null, type: 'user' },
          ...(boundaryTransitioned ? { boundary } : {}),
        };
      }
      if (discardIdx !== -1 && plausible.length === 0) {
        return {
          disposition: 'unsent',
          reason: 'queued_discarded',
          transcript_record: queuedRecord,
          ...(boundaryTransitioned ? { boundary } : {}),
        };
      }
      if (session?.status === 'stopped' && res.size === res.completeOffset && plausible.length === 0) {
        return {
          disposition: 'unsent',
          reason: 'stopped_unconsumed',
          transcript_record: queuedRecord,
          ...(boundaryTransitioned ? { boundary } : {}),
        };
      }
      return {
        disposition: 'queued',
        transcript_record: queuedRecord,
        ...(boundaryTransitioned ? { boundary } : {}),
      };
    };

    if (receipt.disposition === 'queued' && receipt.transcript_record?.type === 'queued_command') {
      const targetOffset = receipt.transcript_record.offset;
      const queueIdx = res.rows.findIndex(r => r.offset === targetOffset && isClaudeQueuedHumanRow(r.row));
      if (queueIdx !== -1) return resolveQueued(queueIdx);
      return {
        disposition: 'queued',
        transcript_record: receipt.transcript_record,
        ...(boundaryTransitioned ? { boundary } : {}),
      };
    }

    // Track the unclaimed matches that only tab expansion made eligible.
    const matchingHumans = [];
    const queuedCandidates = [];
    const expandedCandidates = new Set();
    for (let i = 0; i < res.rows.length; i++) {
      const item = res.rows[i];
      if (isClaudeQueuedHumanRow(item.row)) {
        const kind = claimedQueuedOffsets.has(item.offset) ? null : claudeReceiptTextMatch(claudeTextOf(item.row.attachment.prompt), receipt);
        if (kind === 'exact' || (kind === 'expanded' && isClaudeMainSessionRow(item.row, boundary.cli_session_id))) {
          queuedCandidates.push(i);
          if (kind === 'expanded') expandedCandidates.add(i);
        }
      } else if (isClaudeHumanUserRow(item.row) && !claimedUserOffsets.has(item.offset)) {
        const kind = claudeReceiptTextMatch(claudeTextOf(item.row.message?.content), receipt);
        if (kind && (!item.row.sessionId || !boundary.cli_session_id || item.row.sessionId === boundary.cli_session_id)) {
          matchingHumans.push(i);
          if (kind === 'expanded') expandedCandidates.add(i);
        }
      }
    }
    const firstQueuedIdx = queuedCandidates.length ? queuedCandidates[0] : -1;
    // When expansion introduces a competing prompt, leave selection pending.
    // The exact-only queue keeps its existing order. resolveQueued applies the
    // existing consumption and positive-link checks to later human rows.
    const expansionCompetes = indices => indices.length > 1 && indices.some(i => expandedCandidates.has(i));
    const stillPending = () => ({ disposition: 'pending', ...(boundaryTransitioned ? { boundary } : {}) });
    if (firstQueuedIdx !== -1 && (matchingHumans.length === 0 || firstQueuedIdx < matchingHumans[0])) {
      return expansionCompetes(queuedCandidates) ? stillPending() : resolveQueued(firstQueuedIdx);
    }
    const preQueueHumans = firstQueuedIdx === -1 ? matchingHumans : matchingHumans.filter(idx => idx < firstQueuedIdx);
    let chosenHumanIdx = -1;
    let positivelyLinked = false;
    if (preQueueHumans.length === 1) {
      chosenHumanIdx = preQueueHumans[0];
      positivelyLinked = receipt.intent === 'send_now' && Boolean(intendedTurnId) && isClaudeSameRunSteerRow(res.rows[chosenHumanIdx].row, intendedTurnId);
    } else if (preQueueHumans.length > 1 && receipt.intent === 'send_now' && intendedTurnId) {
      const linkedSteers = preQueueHumans.filter(idx => isClaudeSameRunSteerRow(res.rows[idx].row, intendedTurnId));
      if (linkedSteers.length === 1) { chosenHumanIdx = linkedSteers[0]; positivelyLinked = true; }
    }
    if (chosenHumanIdx !== -1 && !positivelyLinked && expansionCompetes([chosenHumanIdx, ...queuedCandidates])) return stillPending();
    if (chosenHumanIdx !== -1) {
      const item = res.rows[chosenHumanIdx];
      const tail = res.rows.slice(chosenHumanIdx + 1);
      const nextHumanIdx = tail.findIndex(r => isClaudeHumanUserRow(r.row) && !isClaudeSameRunSteerRow(r.row, intendedTurnId));
      const turnRows = nextHumanIdx === -1 ? tail : tail.slice(0, nextHumanIdx);
      const ended = nextHumanIdx !== -1 || claudeTurnEndedInRows(turnRows);
      const rowTurnId = item.row.uuid || item.row.message?.id || `claude:${boundary.cli_session_id}:${item.offset}`;
      const isSameRunSteer = receipt.intent === 'send_now' && isClaudeSameRunSteerRow(item.row, intendedTurnId);
      return {
        disposition: 'accepted',
        turn_id: isSameRunSteer ? intendedTurnId : ((receipt.turn_id && receipt.intent !== 'send_now') ? receipt.turn_id : rowTurnId),
        turn_state: ended ? 'ended' : 'active',
        ...(isSameRunSteer ? { same_turn: true } : {}),
        transcript_record: { offset: item.offset, end_offset: item.endOffset, uuid: item.row.uuid || null, type: 'user' },
        boundary: { ...boundary, offset: res.completeOffset },
      };
    }
    return { disposition: 'pending', ...(boundaryTransitioned ? { boundary } : {}) };
  },
  async leadInputTurn(session, pane, state) {
    const turnId = state?.turn_id || state?.active_turn_id || null;
    const inlineOffset = state?.inline_request_offset;
    const inline = Number.isInteger(inlineOffset);
    const isHuman = row => isClaudeHumanUserRow(row) && (!inline || isClaudeMainSessionRow(row, session.cli_session_id));
    const file = await findBoundTranscript(session, module.exports.findTranscript);
    if (file) {
      const fromOffset = Number.isInteger(state?.offset) ? state.offset : 0;
      let res = readJsonlComplete(file, fromOffset);
      if (inline && (state.boundary?.file !== file || state.boundary.dev !== res.dev || state.boundary.ino !== res.ino
          || res.completeOffset <= inlineOffset)) {
        return { turn_id: turnId, turn_state: 'unknown' };
      }
      if (res.ok) {
        const rowTurnId = r => r.row.uuid || r.row.message?.id || `claude:${session?.cli_session_id || 'unknown'}:${r.offset}`;
        const matchesTurnId = r => {
          if (!turnId) return false;
          if (rowTurnId(r) === turnId) return true;
          return !r.row.uuid && !r.row.message?.id && `claude:${session?.cli_session_id}:${r.offset}` === turnId;
        };
        let humans = [];
        for (let i = 0; i < res.rows.length; i++) {
          if (isHuman(res.rows[i].row)) humans.push(i);
        }
        let targetRowIdx = turnId ? (humans.find(idx => matchesTurnId(res.rows[idx])) ?? -1) : -1;
        if (turnId && targetRowIdx === -1 && fromOffset > 0) {
          const fullRes = readJsonlComplete(file, 0);
          if (fullRes.ok) {
            const fullHumans = [];
            for (let i = 0; i < fullRes.rows.length; i++) {
              if (isHuman(fullRes.rows[i].row)) fullHumans.push(i);
            }
            const fullTargetIdx = fullHumans.find(idx => matchesTurnId(fullRes.rows[idx])) ?? -1;
            if (fullTargetIdx !== -1) {
              res = fullRes;
              humans = fullHumans;
              targetRowIdx = fullTargetIdx;
            }
          }
        }
        if (humans.length > 0) {
          if (turnId && targetRowIdx === -1) {
            return { turn_id: turnId, turn_state: 'unknown' };
          }
          const receipts = Object.values(state?.receipts || session?.lead_input?.receipts || {}).filter(Boolean);
          const sameTurnSteerOffsets = new Set();
          if (turnId) {
            const targetOffset = res.rows[targetRowIdx].offset;
            for (const rec of receipts) {
              if ((rec.disposition === 'accepted' || rec.disposition === undefined) &&
                  rec.turn_id === turnId &&
                  (rec.intent === 'send_now' || rec.intended_turn_id === turnId || rec.same_turn === true) &&
                  Number.isInteger(rec.transcript_record?.offset) &&
                  rec.transcript_record.offset !== targetOffset) {
                sameTurnSteerOffsets.add(rec.transcript_record.offset);
              }
            }
          }
          const isSameRunSteer = item => {
            if (!turnId) return false;
            if (sameTurnSteerOffsets.has(item.offset)) return true;
            return isClaudeSameRunSteerRow(item.row, turnId);
          };

          const lastHumanIdx = humans[humans.length - 1];
          const lastRow = res.rows[lastHumanIdx];
          const lastTurnId = rowTurnId(lastRow);
          const tail = res.rows.slice(lastHumanIdx + 1);
          const paneObs = typeof pane === 'string' ? module.exports.observeTerminalState(session, pane) : null;
          const completionRows = inline ? tail.filter(r => r.offset > inlineOffset && isClaudeMainSessionRow(r.row, session.cli_session_id)) : tail;
          const ended = !paneObs?.run?.active && claudeTurnEndedInRows(completionRows, { includeStopSummary: inline });

          if (turnId) {
            const successorHumans = humans.filter(idx =>
              idx > targetRowIdx &&
              !isSameRunSteer(res.rows[idx]) &&
              !matchesTurnId(res.rows[idx])
            );
            if (successorHumans.length > 0) {
              const successorIdx = successorHumans[successorHumans.length - 1];
              const successorRow = res.rows[successorIdx];
              const successorTurnId = rowTurnId(successorRow);
              const attributedQueued = res.rows.slice(targetRowIdx + 1, successorIdx).some(r =>
                isClaudeQueuedHumanRow(r.row) &&
                normalizeClaudeText(claudeTextOf(r.row.attachment.prompt)) === normalizeClaudeText(claudeTextOf(successorRow.row.message?.content))
              );
              return {
                turn_id: turnId,
                turn_state: 'ended',
                predecessor_terminal: true,
                successor_turn_id: successorTurnId,
                ...(state?.include_successor_offset ? { successor_offset: successorRow.offset } : {}),
                successor_state: ended ? 'ended' : 'active',
                attributed_queued: attributedQueued,
              };
            }
            return {
              turn_id: turnId,
              turn_state: ended ? 'ended' : 'active',
            };
          }

          let effectiveLastTurnId = lastTurnId;
          if (!turnId && (lastRow.row.steering === true || lastRow.row.same_turn === true)) {
            const explicitTarget = lastRow.row.target_turn_id || lastRow.row.intended_turn_id || lastRow.row.turn_id || null;
            if (explicitTarget) {
              effectiveLastTurnId = explicitTarget;
            } else {
              for (let h = humans.length - 1; h >= 0; h--) {
                const candidate = res.rows[humans[h]];
                if (candidate.row.steering !== true && candidate.row.same_turn !== true) {
                  effectiveLastTurnId = rowTurnId(candidate);
                  break;
                }
              }
            }
          }

          return {
            turn_id: effectiveLastTurnId,
            turn_state: ended ? 'ended' : 'active',
          };
        }
      }
    }
    if (typeof pane === 'string') {
      const obs = module.exports.observeTerminalState(session, pane);
      if (obs.run?.active) return { turn_id: turnId, turn_state: 'active' };
      if (!inline && obs.composer?.idle_footer && turnId) return { turn_id: turnId, turn_state: 'ended' };
    }
    return { turn_id: turnId, turn_state: 'unknown' };
  },
  async leadInputCompletion(session, event, state, pane) {
    const evSrc = event?.source_evidence || null;
    if (!evSrc) return { turn_id: null, disposition: 'pending', reason: 'unverified_source' };
    if (evSrc.provider && evSrc.provider !== 'claude') return { turn_id: null, disposition: 'pending', reason: 'provider_mismatch' };
    if (evSrc.session && session?.name && evSrc.session !== session.name) return { turn_id: null, disposition: 'pending', reason: 'session_mismatch' };
    if (evSrc.session_instance && session?.session_instance && evSrc.session_instance !== session.session_instance) return { turn_id: null, disposition: 'pending', reason: 'session_instance_mismatch' };
    if (evSrc.account && session?.account && evSrc.account !== session.account) return { turn_id: null, disposition: 'pending', reason: 'account_mismatch' };
    if (evSrc.pane_generation && session?.pane_generation && evSrc.pane_generation !== session.pane_generation) return { turn_id: null, disposition: 'pending', reason: 'pane_generation_mismatch' };
    const evCliSessionId = evSrc.provider_ids?.cli_session_id || event?.payload?.session_id || null;
    if (evCliSessionId && session?.cli_session_id && evCliSessionId !== session.cli_session_id) return { turn_id: null, disposition: 'pending', reason: 'cli_session_mismatch' };

    const boundFile = await findBoundTranscript(session, module.exports.findTranscript);
    const srcFile = evSrc.transcript?.path || null;
    if (boundFile && srcFile && path.resolve(boundFile) !== path.resolve(srcFile)) {
      return { turn_id: null, disposition: 'pending', reason: 'transcript_mismatch' };
    }
    let transcriptFile = boundFile || null;
    if (!transcriptFile && srcFile) {
      if (session?.source_transcript) return { turn_id: null, disposition: 'pending', reason: 'transcript_mismatch' };
      if (session?.account_dir && !isPathWithinDir(srcFile, path.join(session.account_dir, 'projects'))) {
        return { turn_id: null, disposition: 'pending', reason: 'transcript_outside_account' };
      }
      if (evSrc.transcript?.dev !== undefined && fs.existsSync(srcFile)) transcriptFile = srcFile;
    }
    if (!transcriptFile) return { turn_id: null, disposition: 'pending', reason: 'unverified_transcript' };

    const res = readJsonlComplete(transcriptFile, 0);
    if (!res.ok) return { turn_id: null, disposition: 'pending', reason: 'transcript_unreadable' };
    if (!evSrc.transcript) return { turn_id: null, disposition: 'pending', reason: 'unverified_source_transcript' };
    if (evSrc.transcript.dev !== undefined && (res.dev !== evSrc.transcript.dev || res.ino !== evSrc.transcript.ino)) {
      return { turn_id: null, disposition: 'pending', reason: 'transcript_replaced' };
    }
    const sourceOffset = Number.isInteger(evSrc.transcript.complete_offset) ? evSrc.transcript.complete_offset : res.completeOffset;
    if (res.completeOffset < sourceOffset) {
      return { turn_id: null, disposition: 'pending', reason: 'transcript_truncated' };
    }

    const beforeRows = res.rows.filter(r => r.endOffset <= sourceOffset);
    const afterRows = res.rows.filter(r => r.offset >= sourceOffset);
    let origHuman = null;
    if (Number.isInteger(evSrc.transcript.last_user_offset)) {
      origHuman = beforeRows.find(r => r.offset === evSrc.transcript.last_user_offset && isClaudeHumanUserRow(r.row)) || null;
    } else {
      for (let i = beforeRows.length - 1; i >= 0; i--) {
        if (isClaudeHumanUserRow(beforeRows[i].row)) { origHuman = beforeRows[i]; break; }
      }
    }
    if (!origHuman) {
      return { turn_id: null, disposition: 'pending', reason: 'no_human_run_coordinate' };
    }
    if (evSrc.transcript.last_user_uuid && origHuman.row.uuid && origHuman.row.uuid !== evSrc.transcript.last_user_uuid) {
      return { turn_id: null, disposition: 'pending', reason: 'unmatched_user_coordinate' };
    }

    const cliSessionId = evCliSessionId || session?.cli_session_id || 'unknown';
    let origTurnId = origHuman.row.uuid || origHuman.row.message?.id || `claude:${cliSessionId}:${origHuman.offset}`;
    for (const rec of Object.values(state?.receipts || {})) {
      if (!rec) continue;
      if (rec.transcript_record?.offset === origHuman.offset || (rec.turn_id && rec.turn_id === origTurnId)) {
        if (rec.turn_id) origTurnId = rec.turn_id;
        break;
      }
    }

    const reading = evSrc.reading ? {
      ...(evSrc.reading.at ? { at: evSrc.reading.at } : {}),
      ...(evSrc.reading.five_hour ? { five_hour: { ...evSrc.reading.five_hour } } : {}),
      ...(evSrc.reading.week ? { week: { ...evSrc.reading.week } } : {}),
      ...(evSrc.reading.account ? { account: evSrc.reading.account } : (evSrc.account ? { account: evSrc.account } : {})),
      ...(evSrc.reading.limited_until ? { limited_until: evSrc.reading.limited_until } : {}),
    } : null;

    if (event?.type === 'limit-hit' || event?.type === 'turn-failed') {
      return {
        turn_id: origTurnId,
        disposition: 'terminal',
        error: event.error || 'unknown',
        ...(reading ? { reading } : {}),
        ...(evSrc.limited_until ? { limited_until: evSrc.limited_until } : {}),
      };
    }

    if (event?.type === 'turn-ended') {
      const nextHumanIdx = afterRows.findIndex(r => isClaudeHumanUserRow(r.row) && !isClaudeSameRunSteerRow(r.row, origTurnId));
      const sameRunAfter = nextHumanIdx === -1 ? afterRows : afterRows.slice(0, nextHumanIdx);
      const successorHuman = nextHumanIdx !== -1 ? afterRows[nextHumanIdx] : null;
      if (
        event.payload?.continuation_active === true ||
        hasSameRunClaudeContinuation(sameRunAfter, event.synthetic === true || isClaudeStopMarker(beforeRows.at(-1)?.row))
      ) {
        return { turn_id: origTurnId, disposition: 'continued', reason: 'same_run_continuation' };
      }

      const origHumanIdx = beforeRows.lastIndexOf(origHuman);
      const sameRunBefore = origHumanIdx >= 0 ? beforeRows.slice(origHumanIdx + 1) : [];
      const hasSystemTerminal = [...sameRunBefore, ...sameRunAfter].some(r => r.row && isClaudeTerminalMarker(r.row));
      const verifiedStableIdle = Boolean(state?.stable_idle_turn_id && state.stable_idle_turn_id === origTurnId);
      if (hasSystemTerminal || successorHuman !== null || verifiedStableIdle || event.synthetic === true) {
        const alreadyRecovered = Object.values(state?.receipts || {}).some(rec =>
          rec?.turn_id === origTurnId && rec.completion?.synthetic === true &&
          rec.completion.pane_generation === (session.pane_generation || 1));
        if (alreadyRecovered) return { turn_id: origTurnId, disposition: 'continued', reason: 'completion_already_recovered' };
        return {
          turn_id: origTurnId,
          disposition: 'terminal',
          ...(reading ? { reading } : {}),
        };
      }
      return { turn_id: origTurnId, disposition: 'pending', reason: 'awaiting_terminal_evidence' };
    }

    return { turn_id: origTurnId, disposition: 'pending' };
  },
};

Object.assign(module.exports, require('../message-start-evidence').createWatch(module.exports, (row, text) => (isClaudeHumanUserRow(row) && normalizeClaudeText(claudeTextOf(row.message?.content)) === normalizeClaudeText(text)) || (isClaudeQueuedHumanRow(row) && normalizeClaudeText(claudeTextOf(row.attachment.prompt)) === normalizeClaudeText(text)), async (scope, boundary) => {
  if (!scope || scope.cli_session_id !== boundary.cli_session_id || (scope.account || null) !== boundary.account || (scope.account_dir || null) !== boundary.account_dir || (scope.worktree || scope.primary_worktree || null) !== boundary.worktree) throw new Error('scope mismatch');
  if (!/^[A-Za-z0-9_-]+$/.test(boundary.cli_session_id)) throw new Error('invalid session');
  const root = path.join(boundary.account_dir || usual(), 'projects');
  let entries;
  try { entries = await fs.promises.readdir(root, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const found = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink()) throw new Error('ambiguous project directory');
    if (!entry.isDirectory()) continue;
    const file = path.join(root, entry.name, `${boundary.cli_session_id}.jsonl`);
    try {
      const stat = await fs.promises.lstat(file);
      if (!stat.isFile()) throw new Error('invalid transcript');
      found.push(file);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (found.length > 1) throw new Error('ambiguous transcript');
  return found[0] || null;
}));
