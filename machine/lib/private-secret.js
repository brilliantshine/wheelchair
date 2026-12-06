'use strict';

const http = require('node:http');
const path = require('node:path');
const { containsCredential } = require('../../viewer/pages/credential-guard');

const PRIVATE_TOOLS_RESERVED = 'wheelchair-private-tools';
const PRIVATE_TOOLS_MARKER = Symbol('wheelchair-private-tools');
const DEFAULT_SOCKET = '/run/wheelchair-secret/machine.sock';
const ALLOWED_HUB_ACTIONS = new Set(['health', 'register', 'status', 'cancel']);
const DISALLOWED_HUB_ACTIONS = new Set(['propose', 'list', 'call']);
const ALLOWED_STATES = new Set(['pending', 'missing', 'supplied', 'expired', 'cancelled', 'refused', 'closed', 'restarted']);
const METADATA_STATES = new Set(['pending', 'supplied', 'expired', 'cancelled', 'refused', 'closed']);
const VALID_REFUSAL_CODES = new Set(['approval_required', 'stale_revision', 'invalid_operation']);
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const OP_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_PROPOSAL_BYTES = 65536;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 20000;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

function defaultSocketPath(override) {
  return override || process.env.WHEELCHAIR_PRIVATE_SECRET_SOCKET || DEFAULT_SOCKET;
}

function assertNoCredentials(value, label, status = 422, seen = new Set()) {
  if (typeof value === 'string') {
    if (containsCredential(value)) {
      throw Object.assign(new Error(`${label} must not contain a recognized credential`), { status });
    }
    return;
  }
  if (value === null || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) assertNoCredentials(item, label, status, seen);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (containsCredential(key)) {
      throw Object.assign(new Error(`${label} must not contain a recognized credential`), { status });
    }
    assertNoCredentials(entry, label, status, seen);
  }
}

function validateId(value, field) {
  if (typeof value !== 'string' || !ID_RE.test(value)) {
    throw Object.assign(new Error(`invalid ${field}`), { status: 422 });
  }
}

function validateNonEmptyString(value, field, maxLen = 500) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLen || /[\r\n\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
    throw Object.assign(new Error(`invalid ${field}`), { status: 422 });
  }
}

function validateCardPayload(input) {
  if (!isPlainObject(input)) throw Object.assign(new Error('invalid card payload'), { status: 422 });
  const allowed = new Set(['kind', 'tool_id', 'revision', 'why', 'operation_id', 'replaces_exposed_key']);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw Object.assign(new Error(`field ${key} is not allowed`), { status: 422 });
  }
  validateId(input.tool_id, 'tool_id');
  validateId(input.revision, 'revision');
  validateNonEmptyString(input.why, 'why', 500);
  if (/https?:\/\//i.test(input.why)) {
    throw Object.assign(new Error('why must not contain URLs'), { status: 422 });
  }
  if (Object.hasOwn(input, 'operation_id')) {
    if (typeof input.operation_id !== 'string' || !OP_ID_RE.test(input.operation_id)) {
      throw Object.assign(new Error('invalid operation_id'), { status: 422 });
    }
  }
  if (Object.hasOwn(input, 'replaces_exposed_key') && typeof input.replaces_exposed_key !== 'boolean') {
    throw Object.assign(new Error('invalid replaces_exposed_key'), { status: 422 });
  }
  assertNoCredentials(input, 'private_secret card', 422);
}

function validateProposal(proposal) {
  if (!isPlainObject(proposal)) throw new Error('proposal must be a JSON object');
  let serialized;
  try {
    serialized = JSON.stringify(proposal);
  } catch {
    throw new Error('proposal must be JSON-serializable');
  }
  if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > MAX_PROPOSAL_BYTES) {
    throw new Error('proposal exceeds 64 KiB limit');
  }
  if (typeof proposal.origin === 'string' && proposal.origin) {
    try {
      const parsed = new URL(proposal.origin);
      if (parsed.username || parsed.password) {
        throw new Error('proposal origin must not contain credentials');
      }
    } catch (error) {
      if (error.message === 'proposal origin must not contain credentials') throw error;
    }
  }
  if (isPlainObject(proposal.credential)) {
    for (const secretField of ['value', 'secret', 'token', 'key']) {
      if (Object.hasOwn(proposal.credential, secretField)) {
        throw new Error('proposal credential must not contain a secret value');
      }
    }
  }
  assertNoCredentials(proposal, 'proposal', 422);
}

function validateCallArgs(args) {
  if (args === undefined) return {};
  if (!isPlainObject(args)) throw new Error('args must be a JSON object');
  for (const key of Object.keys(args)) {
    if (!['path', 'query', 'body'].includes(key)) throw new Error(`unexpected args field: ${key}`);
    if (!isPlainObject(args[key])) throw new Error(`args.${key} must be a JSON object`);
  }
  return args;
}

function callBroker(socketPath, endpoint, body, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body === undefined ? {} : body);
    let connected = false;
    let flushed = false;
    const unknownAfterDispatch = () => endpoint === 'call' && connected && flushed;
    const req = http.request(
      {
        socketPath,
        path: `/v1/${endpoint}`,
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
        },
      },
      res => {
        const chunks = [];
        let total = 0;
        let overflow = false;
        res.on('data', chunk => {
          total += chunk.length;
          if (total > MAX_BODY_BYTES) {
            overflow = true;
            req.destroy();
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        res.on('aborted', () => reject(Object.assign(new Error('private secret service aborted response'), {
          status: 502,
          unknown_outcome: unknownAfterDispatch(),
        })));
        res.on('error', err => reject(Object.assign(new Error(err.message || 'private secret service error'), {
          status: 502,
          unknown_outcome: unknownAfterDispatch(),
        })));
        res.on('end', () => {
          if (overflow) {
            return reject(Object.assign(new Error('private secret service response exceeded size limit'), {
              status: 502,
              unknown_outcome: unknownAfterDispatch(),
            }));
          }
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed;
          try { parsed = JSON.parse(raw); } catch {
            return reject(Object.assign(new Error('private secret service returned invalid JSON'), {
              status: 502,
              unknown_outcome: unknownAfterDispatch(),
            }));
          }
          if (!isPlainObject(parsed) || typeof parsed.ok !== 'boolean') {
            return reject(Object.assign(new Error('private secret service returned invalid response'), {
              status: 502,
              unknown_outcome: unknownAfterDispatch(),
            }));
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      },
    );
    req.on('socket', socket => {
      if (!socket.connecting) connected = true;
      else socket.once('connect', () => { connected = true; });
    });
    req.on('finish', () => { flushed = true; });
    req.on('timeout', () => req.destroy(Object.assign(new Error('private secret service timed out'), {
      status: 504,
      unknown_outcome: unknownAfterDispatch(),
    })));
    req.on('error', err => {
      const code = err?.code;
      if (!(connected && flushed) && ['ENOENT', 'ECONNREFUSED', 'EACCES', 'EPERM'].includes(code)) {
        reject(Object.assign(new Error('private secret service unavailable'), {
          status: 503,
          code,
          unknown_outcome: false,
        }));
      } else {
        reject(Object.assign(new Error(err.message || 'private secret service error'), {
          status: err.status || 503,
          code,
          unknown_outcome: err.unknown_outcome !== undefined ? Boolean(err.unknown_outcome) : unknownAfterDispatch(),
        }));
      }
    });
    req.end(payload);
  });
}

function validateHubRequest(input) {
  if (!isPlainObject(input)) throw Object.assign(new Error('invalid request body'), { status: 400 });
  const { action, ...rest } = input;
  if (typeof action !== 'string') throw Object.assign(new Error('action is required'), { status: 400 });
  if (DISALLOWED_HUB_ACTIONS.has(action)) {
    throw Object.assign(new Error(`action ${action} is not allowed on hub route`), { status: 403 });
  }
  if (!ALLOWED_HUB_ACTIONS.has(action)) {
    throw Object.assign(new Error(`unsupported private-secret action: ${action}`), { status: 400 });
  }
  if (action === 'health') {
    if (Object.keys(rest).length > 0) throw Object.assign(new Error('health takes no arguments'), { status: 400 });
    return { action, args: {} };
  }
  if (action === 'register') {
    const allowed = new Set(['instance', 'admission_id', 'deadline', 'tool_id', 'revision', 'why', 'operation_id']);
    for (const key of Object.keys(rest)) {
      if (!allowed.has(key)) throw Object.assign(new Error(`unexpected field: ${key}`), { status: 400 });
    }
    for (const reqKey of ['instance', 'admission_id', 'tool_id', 'revision', 'why']) {
      if (typeof rest[reqKey] !== 'string' || !rest[reqKey].trim() || /[\r\n\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(rest[reqKey])) {
        throw Object.assign(new Error(`${reqKey} is required`), { status: 400 });
      }
    }
    if (/https?:\/\//i.test(rest.why)) {
      throw Object.assign(new Error('why must not contain URLs'), { status: 400 });
    }
    if (!Number.isSafeInteger(rest.deadline) || rest.deadline <= 0) {
      throw Object.assign(new Error('deadline must be a positive epoch ms integer'), { status: 400 });
    }
    if (Object.hasOwn(rest, 'operation_id')) {
      if (typeof rest.operation_id !== 'string' || !rest.operation_id.trim() || !OP_ID_RE.test(rest.operation_id)) {
        throw Object.assign(new Error('invalid operation_id'), { status: 400 });
      }
    }
    assertNoCredentials(rest, 'private-secret register', 400);
    const args = {
      instance: rest.instance,
      admission_id: rest.admission_id,
      deadline: rest.deadline,
      tool_id: rest.tool_id,
      revision: rest.revision,
      why: rest.why,
    };
    if (Object.hasOwn(rest, 'operation_id')) args.operation_id = rest.operation_id;
    return { action, args };
  }
  // status or cancel
  const allowed = new Set(['instance', 'admission_id', 'deadline']);
  for (const key of Object.keys(rest)) {
    if (!allowed.has(key)) throw Object.assign(new Error(`unexpected field: ${key}`), { status: 400 });
  }
  for (const reqKey of ['instance', 'admission_id']) {
    if (typeof rest[reqKey] !== 'string' || !rest[reqKey].trim() || /[\r\n\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(rest[reqKey])) {
      throw Object.assign(new Error(`${reqKey} is required`), { status: 400 });
    }
  }
  if (!Number.isSafeInteger(rest.deadline) || rest.deadline <= 0) {
    throw Object.assign(new Error('deadline must be a positive epoch ms integer'), { status: 400 });
  }
  return {
    action,
    args: {
      instance: rest.instance,
      admission_id: rest.admission_id,
      deadline: rest.deadline,
    },
  };
}

function validateBrokerOutcome(action, brokerRes) {
  const { status, body } = brokerRes;
  if (!body.ok) {
    if (typeof body.error !== 'string' || !body.error) {
      return { status: 502, body: { ok: false, error: 'private secret service returned an invalid error' } };
    }
    return { status: status >= 400 && status < 500 ? status : 502, body: { ok: false, error: body.error } };
  }
  if (action === 'health') {
    if (body.version !== 1 || typeof body.instance !== 'string' || !body.instance || !Number.isSafeInteger(body.now) || body.now <= 0) {
      return { status: 502, body: { ok: false, error: 'private secret service health mismatch' } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        version: 1,
        instance: body.instance,
        now: body.now,
      },
    };
  }
  if (typeof body.instance !== 'string' || !body.instance || typeof body.state !== 'string' || !ALLOWED_STATES.has(body.state)) {
    return { status: 502, body: { ok: false, error: 'private secret service returned invalid state' } };
  }
  const out = {
    ok: true,
    instance: body.instance,
    state: body.state,
  };
  if (body.state === 'pending') {
    if (typeof body.code !== 'string' || !body.code || typeof body.tool_label !== 'string' || !body.tool_label || !Number.isSafeInteger(body.deadline) || body.deadline <= 0) {
      return { status: 502, body: { ok: false, error: 'private secret service pending response missing required fields' } };
    }
    out.code = body.code;
    out.tool_label = body.tool_label;
    out.deadline = body.deadline;
  }
  if (body.state === 'supplied' && Object.hasOwn(body, 'grant_expires_at') && body.grant_expires_at !== undefined && body.grant_expires_at !== null) {
    if (!Number.isSafeInteger(body.grant_expires_at) || body.grant_expires_at <= 0) {
      return { status: 502, body: { ok: false, error: 'private secret service supplied response has invalid grant_expires_at' } };
    }
    out.grant_expires_at = body.grant_expires_at;
  }
  if (body.state === 'refused' && Object.hasOwn(body, 'reason_code') && body.reason_code !== undefined && body.reason_code !== null) {
    if (typeof body.reason_code !== 'string' || !VALID_REFUSAL_CODES.has(body.reason_code)) {
      return { status: 502, body: { ok: false, error: 'private secret service returned invalid reason_code' } };
    }
    out.reason_code = body.reason_code;
  }
  if (METADATA_STATES.has(body.state)) {
    for (const field of ['tool_label', 'origin', 'operation_label', 'reason']) {
      if (Object.hasOwn(body, field) && body[field] !== undefined && body[field] !== null) {
        if (typeof body[field] !== 'string' || !body[field]) {
          return { status: 502, body: { ok: false, error: `private secret service returned invalid ${field}` } };
        }
        out[field] = body[field];
      }
    }
  }
  return { status: 200, body: out };
}

async function handleHubAction(socketPath, input) {
  const { action, args } = validateHubRequest(input);
  try {
    const brokerRes = await callBroker(socketPath, action, args);
    return validateBrokerOutcome(action, brokerRes);
  } catch (error) {
    return {
      status: error.status || 503,
      body: { ok: false, error: error.message || 'private secret service unavailable' },
    };
  }
}

function privateToolsEntry({ socketPath, sandbox } = {}) {
  const resolvedSocket = socketPath || process.env.WHEELCHAIR_PRIVATE_SECRET_SOCKET || '';
  const server = {
    name: PRIVATE_TOOLS_RESERVED,
    folder: 'bridge',
    windows: false,
    wrapped: false,
    entry: {
      type: 'stdio',
      command: process.execPath,
      args: [
        path.join(__dirname, 'private-tool-bridge.js'),
        ...(resolvedSocket ? ['--socket', resolvedSocket] : []),
      ],
      env: sandbox?.codexHome ? { CODEX_HOME: sandbox.codexHome } : {},
    },
  };
  Object.defineProperty(server, PRIVATE_TOOLS_MARKER, { value: true });
  return server;
}

module.exports = {
  PRIVATE_TOOLS_RESERVED,
  PRIVATE_TOOLS_MARKER,
  DEFAULT_SOCKET,
  MAX_PROPOSAL_BYTES,
  MAX_BODY_BYTES,
  DEFAULT_TIMEOUT_MS,
  ALLOWED_HUB_ACTIONS,
  ALLOWED_STATES,
  isPlainObject,
  defaultSocketPath,
  validateCardPayload,
  validateProposal,
  validateCallArgs,
  callBroker,
  validateHubRequest,
  validateBrokerOutcome,
  handleHubAction,
  privateToolsEntry,
};
