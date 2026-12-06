'use strict';

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const connectors = require('../../connectors');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECIMAL_ID_RE = /^\d{1,32}$/;
const SESSION_RE = /^wc-[a-zA-Z0-9._-]{1,128}$/;
const PROVIDER_RE = /^[a-z0-9_-]{1,32}$/i;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const RECEIPT_SOURCES = new Set(['direct', 'raw-spool']);
const STAGES = new Set(['bridge', 'receipt', 'applied']);
const DEFAULT_MAX_QUEUE = 64;
const DEFAULT_LOGGER_TIMEOUT_MS = 5000;

function nowIso() {
  return new Date().toISOString();
}

function sanitizeIsoTimestamp(value) {
  if (typeof value !== 'string' || !ISO_UTC_RE.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const canonical = new Date(ms).toISOString();
  return canonical === value ? canonical : null;
}

function sanitizeUuid(value) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) return null;
  return value.toLowerCase();
}

function sanitizeTurnId(value) {
  if (typeof value !== 'string') return null;
  if (DECIMAL_ID_RE.test(value)) return value;
  return sanitizeUuid(value);
}

function sanitizeMatch(value, re) {
  if (typeof value !== 'string' || !re.test(value)) return null;
  return value;
}

function resolveHookProvider(value) {
  const token = sanitizeMatch(value, PROVIDER_RE);
  if (!token) return null;
  const byCli = connectors.manifest(token);
  if (byCli) return byCli.cli;
  const byProvider = connectors.byProvider(token);
  if (byProvider) return byProvider.cli;
  return null;
}

function hookTimingConfig(cliOrProvider) {
  const cli = resolveHookProvider(cliOrProvider);
  if (!cli) return null;
  return connectors.manifest(cli)?.hook?.timing || null;
}

function isTimingConsistent(cliOrProvider, providerEvent, translatedType) {
  const timing = hookTimingConfig(cliOrProvider);
  if (!timing || typeof providerEvent !== 'string' || typeof translatedType !== 'string') return false;
  if (!Object.hasOwn(timing.events, providerEvent)) return false;
  return timing.events[providerEvent].includes(translatedType);
}

function sanitizeHookTiming(input, overrides = {}) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  const ov = overrides && typeof overrides === 'object' && !Array.isArray(overrides) ? overrides : {};
  if (!src && !Object.keys(ov).length) return null;
  const pick = key => (Object.hasOwn(ov, key) ? ov[key] : src?.[key]);

  const traceId = sanitizeUuid(pick('trace_id'));
  const bridgeStartedAt = sanitizeIsoTimestamp(pick('bridge_started_at'));
  const provider = resolveHookProvider(pick('provider'));
  const timing = provider ? hookTimingConfig(provider) : null;
  const rawEvent = pick('provider_event');
  const providerEvent = timing && typeof rawEvent === 'string' && Object.hasOwn(timing.events, rawEvent) ? rawEvent : null;
  if (!traceId || !bridgeStartedAt || !provider || !providerEvent) return null;

  const out = {
    trace_id: traceId,
    bridge_started_at: bridgeStartedAt,
    provider,
    provider_event: providerEvent,
  };

  const machineReceivedAt = sanitizeIsoTimestamp(pick('machine_received_at'));
  if (machineReceivedAt) out.machine_received_at = machineReceivedAt;

  const receiptSource = pick('receipt_source');
  if (typeof receiptSource === 'string' && RECEIPT_SOURCES.has(receiptSource)) {
    out.receipt_source = receiptSource;
  }

  const providerThreadId = sanitizeUuid(pick('provider_thread_id'));
  if (providerThreadId) out.provider_thread_id = providerThreadId;

  const providerTurnId = sanitizeTurnId(pick('provider_turn_id'));
  if (providerTurnId) out.provider_turn_id = providerTurnId;

  const providerSessionId = sanitizeUuid(pick('provider_session_id'));
  if (providerSessionId) out.provider_session_id = providerSessionId;

  return out;
}

function buildTimingLogRecord(stage, fields = {}) {
  if (typeof stage !== 'string' || !STAGES.has(stage)) return null;
  const src = fields && typeof fields === 'object' && !Array.isArray(fields) ? fields : {};
  const timing = sanitizeHookTiming(src.hook_timing && typeof src.hook_timing === 'object' ? src.hook_timing : src);
  if (!timing) return null;

  const session = sanitizeMatch(src.session, SESSION_RE);
  if (!session) return null;

  const record = { stage, session };
  const deliveryId = sanitizeUuid(src.delivery_id);
  if (deliveryId) record.delivery_id = deliveryId;

  if (stage === 'receipt' || stage === 'applied') {
    if (!timing.machine_received_at || !timing.receipt_source) return null;
  }

  if (stage === 'applied') {
    const appliedAt = sanitizeIsoTimestamp(src.applied_at);
    if (!appliedAt || !deliveryId) return null;
    record.applied_at = appliedAt;
  }

  Object.assign(record, timing);
  return record;
}

function formatTimingLogLine(stage, fields = {}) {
  const record = buildTimingLogRecord(stage, fields);
  if (!record) return null;
  return `hook_timing ${stage} ${JSON.stringify(record)}`;
}

function writeToFd(fd, line) {
  const buf = Buffer.from(`${line}\n`, 'utf8');
  return new Promise((resolve, reject) => {
    let offset = 0;
    const step = () => {
      fs.write(fd, buf, offset, buf.length - offset, null, (err, written) => {
        if (err) { reject(err); return; }
        if (!written) { reject(new Error('zero-byte write')); return; }
        offset += written;
        if (offset < buf.length) step();
        else resolve();
      });
    };
    step();
  });
}

function createAsyncTraceLogger(options = {}) {
  const maxQueue = Number.isInteger(options.maxQueue) && options.maxQueue >= 1 ? options.maxQueue : DEFAULT_MAX_QUEUE;
  const fd = Number.isInteger(options.fd) ? options.fd : 2;
  const writeFn = typeof options.write === 'function' ? options.write : line => writeToFd(fd, line);
  const onDrop = typeof options.onDrop === 'function' ? options.onDrop : null;

  const queue = [];
  let inFlight = false;
  let scheduled = false;
  let drainPromise = null;
  let written = 0;
  let dropped = 0;

  const drop = reason => {
    dropped += 1;
    if (onDrop) {
      try { onDrop(reason); } catch { /* ignore */ }
    }
  };

  async function drain() {
    while (queue.length > 0) {
      const line = queue.shift();
      inFlight = true;
      try {
        await writeFn(line);
        written += 1;
      } catch {
        drop('write-error');
      } finally {
        inFlight = false;
      }
    }
  }

  function flush() {
    if (drainPromise) return drainPromise;
    drainPromise = drain().finally(() => {
      drainPromise = null;
      if (queue.length > 0 && !scheduled) {
        scheduled = true;
        setImmediate(() => {
          scheduled = false;
          flush();
        });
      }
    });
    return drainPromise;
  }

  function log(stage, fields = {}) {
    const line = formatTimingLogLine(stage, fields);
    if (!line) return false;
    if (queue.length >= maxQueue) {
      drop('queue-full');
      return false;
    }
    queue.push(line);
    if (!inFlight && !scheduled && !drainPromise) {
      scheduled = true;
      setImmediate(() => {
        scheduled = false;
        flush();
      });
    }
    return true;
  }

  function stats() {
    return { queued: queue.length, inFlight, written, dropped };
  }

  return { log, flush, stats };
}

function emitLinuxBridgeBreadcrumb(fields) {
  if (process.platform !== 'linux') return false;
  const line = formatTimingLogLine('bridge', fields);
  if (!line) return false;
  const rawTimeout = Number(process.env.WHEELCHAIR_LOGGER_TIMEOUT_MS ?? DEFAULT_LOGGER_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 50 ? Math.min(rawTimeout, 30_000) : DEFAULT_LOGGER_TIMEOUT_MS;

  const watchdogScript = [
    "const { spawn } = require('node:child_process');",
    'const [tag, line, ms] = process.argv.slice(1);',
    "const child = spawn('logger', ['-t', tag, '--', line], { stdio: 'ignore' });",
    'const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} process.exit(0); }, Number(ms));',
    "child.once('error', () => { clearTimeout(timer); process.exit(0); });",
    "child.once('exit', () => { clearTimeout(timer); process.exit(0); });",
  ].join(' ');

  try {
    const child = spawn(process.execPath, ['-e', watchdogScript, 'wheelchair-hook', line, String(timeoutMs)], {
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  nowIso,
  sanitizeIsoTimestamp,
  resolveHookProvider,
  hookTimingConfig,
  isTimingConsistent,
  sanitizeHookTiming,
  buildTimingLogRecord,
  formatTimingLogLine,
  createAsyncTraceLogger,
  emitLinuxBridgeBreadcrumb,
};
