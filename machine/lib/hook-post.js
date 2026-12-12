#!/usr/bin/env node
'use strict';

// Kept standalone so a hook can spool while machine/service.js is not running.
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const { nowIso, sanitizeIsoTimestamp, isTimingConsistent, sanitizeHookTiming, emitLinuxBridgeBreadcrumb } = require('./hook-timing');

const COMPLETION_EVENT_TYPES = new Set(['turn-ended', 'turn-failed', 'limit-hit']);

function extractUsageFromRow(row) {
  if (!row || typeof row !== 'object') return null;
  if (row.type === 'PLANNER_RESPONSE') {
    const u = {
      ...(row.input_tokens !== undefined ? { input_tokens: row.input_tokens } : {}),
      ...(row.output_tokens !== undefined ? { output_tokens: row.output_tokens } : {}),
      ...(row.cache_read_tokens !== undefined ? { cache_read_tokens: row.cache_read_tokens } : {}),
      ...(row.cache_creation_tokens !== undefined ? { cache_creation_tokens: row.cache_creation_tokens } : {}),
    };
    return Object.keys(u).length ? u : null;
  }
  if (row.message?.usage && typeof row.message.usage === 'object') return row.message.usage;
  if (row.usage && typeof row.usage === 'object') return row.usage;
  return null;
}

function isClaudeHumanRow(row) {
  if (!row || row.type !== 'user' || row.origin?.kind !== 'human' || row.isMeta === true || row.isSynthetic === true) return false;
  const content = row.message?.content;
  if (Array.isArray(content) && content.length > 0 && content.every(p => p?.type === 'tool_result')) return false;
  const text = typeof content === 'string'
    ? content
    : (Array.isArray(content) ? content.filter(i => i && ['text', 'input_text', 'output_text'].includes(i.type)).map(i => i.text || '').join('') : '');
  if (text.replace(/<pasted_content\s+id=[^>]*>/g, '').replace(/<\/pasted_content\s+id=[^>]*>/g, '').trim().startsWith('<task-notification>')) return false;
  return true;
}

function readStoredSession(state, session) {
  if (!state || !session) return null;
  try {
    const raw = fsSync.readFileSync(path.join(state, 'sessions.json'), 'utf8');
    const sessions = JSON.parse(raw);
    const entry = sessions && typeof sessions === 'object' ? sessions[session] : null;
    return entry && typeof entry === 'object' ? entry : null;
  } catch {
    return null;
  }
}

function isPathWithin(childPath, parentDir) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(childPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function validateSourceTranscriptPath(transcriptPath, { kind, raw, item, storedSession }) {
  if (!transcriptPath || typeof transcriptPath !== 'string' || !path.isAbsolute(transcriptPath)) return false;
  let lstat;
  try {
    lstat = fsSync.lstatSync(transcriptPath);
  } catch {
    return false;
  }
  if (!lstat.isFile()) return false;
  if (storedSession) {
    if (storedSession.cli && storedSession.cli !== kind) return false;
    if (storedSession.cli_session_id && raw?.session_id && storedSession.cli_session_id !== raw.session_id) return false;
    const convId = item?.conversation_id || raw?.conversationId || null;
    if (storedSession.agy_conversation_id && convId && storedSession.agy_conversation_id !== convId) return false;
    if (storedSession.source_transcript) {
      if (path.resolve(transcriptPath) !== path.resolve(storedSession.source_transcript)) return false;
    } else if (storedSession.account_dir && storedSession.cli_session_id) {
      const projectsDir = path.join(storedSession.account_dir, 'projects');
      if (!isPathWithin(transcriptPath, projectsDir)) return false;
      if (path.basename(transcriptPath) !== `${storedSession.cli_session_id}.jsonl`) return false;
    }
  }
  return true;
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const prop of Object.values(value)) {
    deepFreeze(prop);
  }
  return value;
}

function inspectTranscriptSnapshot(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return null;
  let fd;
  try {
    fd = fsSync.openSync(transcriptPath, 'r');
    const stat = fsSync.fstatSync(fd);
    if (!stat.isFile()) return null;
    const buffer = Buffer.alloc(64 * 1024);
    const decoder = new StringDecoder('utf8');
    let offset = 0;
    let leftover = '';
    let lineStartOffset = 0;
    let completeOffset = 0;
    let lastRowOffset = null;
    let lastRowType = null;
    let lastUserOffset = null;
    let lastUserType = null;
    let lastUserUuid = null;
    let lastUserStepIndex = null;
    let lastUserCreatedAt = null;
    let lastTerminalOffset = null;
    let lastTerminalType = null;
    let usage = null;
    while (offset < stat.size) {
      const n = fsSync.readSync(fd, buffer, 0, Math.min(buffer.length, stat.size - offset), offset);
      if (!n) break;
      offset += n;
      const chunkText = leftover + decoder.write(buffer.subarray(0, n));
      const lines = chunkText.split('\n');
      leftover = lines.pop();
      for (const rawLine of lines) {
        const lineByteLen = Buffer.byteLength(rawLine, 'utf8') + 1;
        const rowOffset = lineStartOffset;
        lineStartOffset += lineByteLen;
        const trimmed = rawLine.replace(/\r$/, '').trim();
        if (!trimmed) {
          completeOffset = lineStartOffset;
          continue;
        }
        try {
          const row = JSON.parse(trimmed);
          completeOffset = lineStartOffset;
          lastRowOffset = rowOffset;
          lastRowType = row?.type || null;
          if (row?.type === 'USER_INPUT') {
            lastUserOffset = rowOffset;
            lastUserType = row.type;
            lastUserStepIndex = row.step_index ?? null;
            lastUserCreatedAt = row.created_at ?? null;
          } else if (isClaudeHumanRow(row)) {
            lastUserOffset = rowOffset;
            lastUserType = row.type;
            lastUserUuid = row.uuid || row.message?.id || null;
          }
          if (row?.type === 'system' && ['stop_hook_summary', 'turn_duration', 'interrupted'].includes(row.subtype)) {
            lastTerminalOffset = rowOffset;
            lastTerminalType = row.subtype;
          } else if (row?.type === 'PLANNER_RESPONSE' && row.status === 'DONE' && (!Array.isArray(row.tool_calls) || row.tool_calls.length === 0)) {
            lastTerminalOffset = rowOffset;
            lastTerminalType = 'PLANNER_RESPONSE';
          }
          const rowUsage = extractUsageFromRow(row);
          if (rowUsage) usage = rowUsage;
        } catch {
          // Stop advancing complete_offset past an incomplete/corrupt JSONL line.
          return {
            path: transcriptPath,
            dev: stat.dev,
            ino: stat.ino,
            size: stat.size,
            complete_offset: completeOffset,
            ...(lastRowOffset !== null ? { last_row_offset: lastRowOffset, last_row_type: lastRowType } : {}),
            ...(lastUserOffset !== null ? {
              last_user_offset: lastUserOffset,
              last_user_type: lastUserType,
              ...(lastUserUuid ? { last_user_uuid: lastUserUuid } : {}),
              ...(lastUserStepIndex !== null ? { last_user_step_index: lastUserStepIndex } : {}),
              ...(lastUserCreatedAt !== null ? { last_user_created_at: lastUserCreatedAt } : {}),
            } : {}),
            ...(lastTerminalOffset !== null ? { last_terminal_offset: lastTerminalOffset, last_terminal_type: lastTerminalType } : {}),
            ...(usage ? { usage } : {}),
          };
        }
      }
    }
    return {
      path: transcriptPath,
      dev: stat.dev,
      ino: stat.ino,
      size: stat.size,
      complete_offset: completeOffset,
      ...(lastRowOffset !== null ? { last_row_offset: lastRowOffset, last_row_type: lastRowType } : {}),
      ...(lastUserOffset !== null ? {
        last_user_offset: lastUserOffset,
        last_user_type: lastUserType,
        ...(lastUserUuid ? { last_user_uuid: lastUserUuid } : {}),
        ...(lastUserStepIndex !== null ? { last_user_step_index: lastUserStepIndex } : {}),
        ...(lastUserCreatedAt !== null ? { last_user_created_at: lastUserCreatedAt } : {}),
      } : {}),
      ...(lastTerminalOffset !== null ? { last_terminal_offset: lastTerminalOffset, last_terminal_type: lastTerminalType } : {}),
      ...(usage ? { usage } : {}),
    };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { fsSync.closeSync(fd); } catch {}
    }
  }
}

function sanitizeSourceReading({ kind, raw, adapter, storedSession, bridgeStartedAt, originAccount, originGeneration }) {
  if (raw?.rate_limits && typeof adapter?.usageFrom === 'function') {
    const parsed = adapter.usageFrom(raw);
    if (parsed) {
      return {
        ...parsed,
        at: bridgeStartedAt,
        ...(originAccount ? { account: originAccount } : {}),
      };
    }
  }
  const snap = storedSession?.last_reading;
  if (snap && typeof snap === 'object' && (!storedSession.cli || storedSession.cli === kind)) {
    const acctOk = !originAccount || !snap.account || snap.account === originAccount;
    const genOk = !originGeneration || !storedSession.pane_generation || storedSession.pane_generation === originGeneration;
    if (acctOk && genOk) {
      return {
        ...(snap.at ? { at: snap.at } : {}),
        ...(snap.five_hour ? { five_hour: { ...snap.five_hour } } : {}),
        ...(snap.week ? { week: { ...snap.week } } : {}),
        ...(snap.account ? { account: snap.account } : (originAccount ? { account: originAccount } : {})),
        ...(snap.limited_until ? { limited_until: snap.limited_until } : {}),
      };
    }
  }
  return null;
}

function buildSourceEvidence({ storedSession, kind, session, raw, item, adapter, bridgeStartedAt, originAccount, originGeneration }) {
  const transcriptPath = item?.agy_transcript || item?.transcript_path || raw?.transcriptPath || raw?.transcript_path || null;
  const validTranscript = validateSourceTranscriptPath(transcriptPath, { kind, raw, item, storedSession });
  const transcript = validTranscript ? inspectTranscriptSnapshot(transcriptPath) : null;
  const paneId = process.env.TMUX_PANE || process.env.WHEELCHAIR_PANE_ID || null;
  const reading = sanitizeSourceReading({ kind, raw, adapter, storedSession, bridgeStartedAt, originAccount, originGeneration });
  const usage = transcript?.usage || null;
  const providerIds = {};
  if (item?.conversation_id || raw?.conversationId) providerIds.conversation_id = item?.conversation_id || raw?.conversationId;
  if (raw?.session_id) providerIds.cli_session_id = raw.session_id;
  if (item?.turn_id || raw?.turn_id || raw?.['turn-id']) providerIds.turn_id = item?.turn_id || raw?.turn_id || raw?.['turn-id'];
  return deepFreeze({
    observed_at: bridgeStartedAt,
    provider: kind,
    session,
    ...(storedSession?.session_instance ? { session_instance: storedSession.session_instance } : {}),
    account: originAccount || storedSession?.account || null,
    pane_generation: originGeneration ?? storedSession?.pane_generation ?? null,
    pane_id: paneId,
    ...(Object.keys(providerIds).length ? { provider_ids: providerIds } : {}),
    ...(transcript ? { transcript } : {}),
    ...(reading ? { reading } : {}),
    ...(usage ? { usage } : {}),
  });
}

async function stageEventFile(state, payloadItem, session) {
  const directory = path.join(state, 'spool', 'events');
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const filename = `${String(Date.now()).padStart(15, '0')}-${crypto.randomUUID()}.json`;
  const temporary = path.join(directory, `.${filename}.tmp`);
  const finalPath = path.join(directory, filename);
  const fh = await fs.open(temporary, 'w', 0o600);
  try {
    await fh.writeFile(JSON.stringify({ ...payloadItem, session }) + '\n', 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.rename(temporary, finalPath);
  return finalPath;
}

function buildBridgeHookTiming(raw, manifest, kind, itemType, bridgeStartedAt) {
  const eventField = manifest?.hook?.timing?.eventField;
  const rawEvent = eventField && raw && typeof raw === 'object' && !Array.isArray(raw) ? raw[eventField] : null;
  if (!isTimingConsistent(kind, rawEvent, itemType)) return null;
  return sanitizeHookTiming({
    trace_id: crypto.randomUUID(),
    bridge_started_at: bridgeStartedAt,
    provider: kind,
    provider_event: rawEvent,
    provider_thread_id: raw['thread-id'] ?? raw.thread_id,
    provider_turn_id: raw['turn-id'] ?? raw.turn_id,
    provider_session_id: raw.session_id ?? raw['session-id'],
  });
}

async function main() {
  const [state, token, kind, session] = process.argv.slice(2);
  const text = await new Promise(resolve => { let value = ''; process.stdin.on('data', chunk => { value += chunk; }); process.stdin.on('end', () => resolve(value)); });
  let raw;
  try { raw = JSON.parse(text); } catch { process.exitCode = 0; return; }
  const connectors = require('../../connectors');
  const manifest = connectors.manifest(kind);
  const adapter = manifest && connectors.machine(kind);
  const event = adapter?.hookEvent(raw);
  if (!event) return;
  const bridgeStartedAt = sanitizeIsoTimestamp(process.env.WHEELCHAIR_BRIDGE_STARTED_AT) || nowIso();
  const originAccount = process.env.WHEELCHAIR_ACCOUNT || null;
  const rawGen = Number(process.env.WHEELCHAIR_PANE_GENERATION);
  const originGeneration = Number.isInteger(rawGen) && rawGen >= 1 ? rawGen : null;
  const origin = originAccount && originGeneration ? { account: originAccount, generation: originGeneration } : null;
  const config = await fs.readFile(path.join(state, 'machine.json'), 'utf8').then(JSON.parse).catch(() => ({}));
  for (const item of Array.isArray(event) ? event : [event]) {
  const sourceId = item?.source_id || `${kind}:${session}:${crypto.randomUUID()}`;
  let payloadItem = {
    ...item,
    source_id: sourceId,
    observed_at: item?.observed_at || bridgeStartedAt,
    ...(origin ? { origin } : {}),
  };
  let hookTiming = null;
  try {
    hookTiming = buildBridgeHookTiming(raw, manifest, kind, item?.type, bridgeStartedAt);
  } catch { /* diagnostics must never block hook delivery */ }
  if (hookTiming) {
    payloadItem = { ...payloadItem, hook_timing: hookTiming };
    try {
      emitLinuxBridgeBreadcrumb({ session, hook_timing: hookTiming });
    } catch { /* diagnostics must never block hook delivery */ }
  }
  const isCompletion = COMPLETION_EVENT_TYPES.has(item?.type);
  if (isCompletion) {
    const storedSession = readStoredSession(state, session);
    const currentLaunch = typeof token === 'string' && token.length > 0 && storedSession?.token === token && storedSession.cli === kind
      && storedSession.account === originAccount && storedSession.pane_generation === originGeneration;
    payloadItem = {
      ...payloadItem,
      ...(currentLaunch && storedSession.session_instance ? { session_instance: storedSession.session_instance } : {}),
      source_evidence: buildSourceEvidence({ storedSession, kind, session, raw, item, adapter, bridgeStartedAt, originAccount, originGeneration }),
    };
  }
  let stagedPath = null;
  if (isCompletion) {
    stagedPath = await stageEventFile(state, payloadItem, session);
  }
  const body = JSON.stringify(payloadItem);
  const response = await new Promise(resolve => {
    if (!config.port) { resolve({ statusCode: 0, body: '' }); return; }
    const request = http.request({ host: config.host, port: config.port, method: 'POST', path: '/v1/agent/hooks', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-wheelchair-session-token': token } }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ statusCode: res.statusCode || 0, body: data }));
    });
    request.on('error', () => resolve({ statusCode: 0, body: '' }));
    request.end(body);
  });
  if (stagedPath) {
    if (response.statusCode >= 200 && response.statusCode < 300) {
      let deferred = false;
      try { deferred = JSON.parse(response.body)?.deferred === true; } catch {}
      if (!deferred) await fs.unlink(stagedPath).catch(() => {});
    } else if (response.statusCode >= 400 && response.statusCode < 500) {
      await fs.unlink(stagedPath).catch(() => {});
    }
    continue;
  }
  if (response.statusCode >= 200 && response.statusCode < 300) continue;
  await stageEventFile(state, payloadItem, session);
  }
}
main().catch(() => { process.exitCode = 0; });
