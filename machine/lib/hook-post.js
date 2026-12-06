#!/usr/bin/env node
'use strict';

// Kept standalone so a hook can spool while machine/service.js is not running.
const fs = require('node:fs/promises');
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { nowIso, sanitizeIsoTimestamp, isTimingConsistent, sanitizeHookTiming, emitLinuxBridgeBreadcrumb } = require('./hook-timing');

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
  let payloadItem = origin ? { ...item, origin } : item;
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
  const body = JSON.stringify(payloadItem);
  const posted = await new Promise(resolve => {
    const request = http.request({ host: config.host, port: config.port, method: 'POST', path: '/v1/agent/hooks', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-wheelchair-session-token': token } }, response => { response.resume(); response.on('end', () => resolve(response.statusCode >= 200 && response.statusCode < 300)); });
    request.on('error', () => resolve(false)); request.end(body);
  });
  if (posted) continue;
  const directory = path.join(state, 'spool', 'events');
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const filename = `${String(Date.now()).padStart(15, '0')}-${crypto.randomUUID()}.json`;
  const temporary = path.join(directory, `.${filename}.tmp`);
  await fs.writeFile(temporary, JSON.stringify({ ...payloadItem, session }) + '\n', { mode: 0o600 });
  await fs.rename(temporary, path.join(directory, filename));
  }
}
main().catch(() => { process.exitCode = 0; });
