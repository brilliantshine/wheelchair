'use strict';
// Log when an event was applied
module.exports = { emitAppliedTrace };
const { createAsyncTraceLogger, resolveHookProvider, isTimingConsistent, sanitizeHookTiming } = require('../../../machine/lib/hook-timing.js');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let defaultTraceLogger = null;
function traceLoggerFor(hub) {
  return hub?.traceLogger || (defaultTraceLogger ||= createAsyncTraceLogger());
}
function isConsistentTiming(target, type, turnEnded, timing) {
  if (!timing || !timing.trace_id || !timing.bridge_started_at || !timing.machine_received_at || !timing.receipt_source) return false;
  const targetCli = resolveHookProvider(target.provider);
  if (!targetCli || timing.provider !== targetCli) return false;
  const translatedType = turnEnded ? 'turn-ended' : type;
  return isTimingConsistent(targetCli, timing.provider_event, translatedType);
}
function emitAppliedTrace(hub, target, type, turnEnded, payload, appliedAt) {
  if (typeof payload.delivery_id !== 'string' || !UUID_RE.test(payload.delivery_id)) return false;
  const timing = sanitizeHookTiming(payload.hook_timing);
  if (!isConsistentTiming(target, type, turnEnded, timing)) return false;
  try {
    return traceLoggerFor(hub).log('applied', {
      session: target.name,
      delivery_id: payload.delivery_id,
      applied_at: appliedAt,
      hook_timing: timing,
    });
  } catch {
    return false;
  }
}
