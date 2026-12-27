'use strict';

// Spec "Machine service on the hub": authenticated hub-to-service requests.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const https = require('node:https');
const { appError } = require('./state.js');

function requestJson(urlText, method, headers = {}, body, timeout = 5000, strict = false, signal) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlText);
    const payload = body === undefined ? '' : JSON.stringify(body);
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.request(
      url,
      {
        method,
        headers: {
          ...headers,
          ...(body === undefined
            ? {}
            : {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload),
            }),
        },
        timeout,
        signal,
      },
      (response) => {
        response.setEncoding('utf8');
        let output = '';
        response.on('aborted', () => reject(new Error('machine connection dropped')));
        response.on('error', reject);
        response.on('data', (chunk) => { output += chunk; });
        response.on('end', () => {
          try {
            resolve({ status: response.statusCode, body: strict ? JSON.parse(output) : (output ? JSON.parse(output) : {}) });
          } catch {
            // A strict 404 with a non-JSON body still means "absent", not a broken machine.
            if (strict && response.statusCode === 404) return resolve({ status: 404, body: {} });
            if (strict) return reject(new Error('machine returned invalid JSON'));
            resolve({ status: response.statusCode, body: { raw: output } });
          }
        });
      },
    );
    const wallTimer = strict ? setTimeout(() => request.destroy(new Error('machine timeout')), timeout) : null;
    request.on('close', () => clearTimeout(wallTimer));
    request.on('timeout', () => request.destroy(new Error('machine timeout')));
    request.on('error', reject);
    request.end(payload);
  });
}

class MachineClient {
  constructor(state) {
    this.state = state;
  }

  async secret(machine) {
    if (machine.secret) return machine.secret;
    if (!machine.secret_file) return '';
    return (await fs.readFile(machine.secret_file, 'utf8')).trim();
  }

  url(machine, suffix) {
    const host = machine.address || machine.host || '127.0.0.1';
    return `http://${host}:${machine.port || 7374}${suffix}`;
  }

  async prepareCall(machineName, suffix, method, body, timeout = 5000) {
    const machine = await this.state.machine(machineName);
    const secret = await this.secret(machine);
    // Old services ignore unknown JSON fields on /v1/sessions. A distinct
    // path keeps a pinned launch from ever reaching their terminal launcher.
    const native = method === 'POST' && suffix === '/v1/sessions'
      && (machine.required_native_protocol !== undefined || body?.required_native_protocol !== undefined);
    if (native) {
      if ([machine.required_native_protocol, body?.required_native_protocol].some(v => v !== undefined && v !== 1))
        throw appError(409, 'unsupported native session protocol');
      body = { ...body, required_native_protocol: 1 };
      suffix = '/v1/native/sessions';
    }
    const url = this.url(machine, suffix);
    return async () => {
      const result = await requestJson(url, method, { 'x-wheelchair-machine-secret': secret }, body, timeout);
      if (native && result.status === 404) throw appError(409, 'machine does not support required native sessions');
      if (result.status < 200 || result.status >= 300) {
        const error = appError(result.status || 502, result.body.error || 'machine refused request');
        error.machine_response = true;
        if (typeof result.body.code === 'string') error.code = result.body.code;
        if (result.status >= 400 && result.status < 500 && result.body.agent_reason === true) error.agent_reason = true;
        for (const key of ['branch', 'alias']) if (typeof result.body[key] === 'string') error[key] = result.body[key];
        throw error;
      }
      // A malformed success may have started a process. Keep it in the
      // existing unanswered-start path, never a confirmed launch refusal.
      if (native && (result.body?.transport !== 'native' || result.body.native_runtime?.version !== 1
          || result.body.thread_id !== body.thread_id || result.body.role !== body.role || result.body.cli !== body.cli
          || (body.name && result.body.name !== body.name))) throw Error('unconfirmed native launch');
      return result.body;
    };
  }

  async call(machineName, suffix, method, body, timeout = 5000) {
    const send = await this.prepareCall(machineName, suffix, method, body, timeout);
    return send();
  }


  async tryCheckout(machineName, input) {
    let timer;
    try {
      return await Promise.race([
        this.call(machineName, '/v1/try', 'POST', input),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('machine timeout')), 5000); }),
      ]);
    } catch (error) {
      if (error.status) throw error;
      throw appError(502, `Can't reach ${machineName}.`);
    } finally { clearTimeout(timer); }
  }

  async preparePassThrough(machineName, suffix, method, body, timeout = 5000) {
    const machine = await this.state.machine(machineName);
    const secret = await this.secret(machine);
    const url = this.url(machine, suffix);
    return () => requestJson(url, method, { 'x-wheelchair-machine-secret': secret }, body, timeout, true);
  }

  async passThrough(machineName, suffix, method, body, timeout = 5000, signal) {
    const machine = await this.state.machine(machineName);
    const secret = await this.secret(machine);
    if (signal?.aborted) throw new Error('machine timeout');
    return requestJson(this.url(machine, suffix), method,
      { 'x-wheelchair-machine-secret': secret }, body, timeout, true, signal);
  }

  async startReceipt(machineName, identity) {
    const machine = await this.state.machine(machineName);
    const secret = await this.secret(machine);
    const query = new URLSearchParams({ thread_id: identity.thread_id, role: identity.role, attempt_id: identity.dispatch_attempt_id || identity.attempt_id });
    if (identity.started_by) query.set('started_by', identity.started_by);
    if (identity.started_by_instance) query.set('started_by_instance', identity.started_by_instance);
    return requestJson(this.url(machine, `/v1/sessions/${encodeURIComponent(identity.name)}/start-receipt?${query}`), 'GET',
      { 'x-wheelchair-machine-secret': secret, ...(identity.token ? { 'x-wheelchair-start-token': identity.token } : {}) },
      undefined, 5000, true);
  }

  // Spec "Decline": one synchronous call, ten seconds overall (not merely idle) before the hub
  // gives up. `sudoCancelTimeout` is a property so a test can shorten it.
  async sudoCancel(machineName, requestId) {
    const limit = this.sudoCancelTimeout || 10_000;
    let timer;
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('machine timeout')), limit);
    });
    try {
      return await Promise.race([
        this.call(machineName, `/v1/sudo/${encodeURIComponent(requestId)}/cancel`, 'POST', {}, limit),
        deadline,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async commandStart(machineName, body) {
    const limit = this.commandStartTimeout || 10_000;
    let timer;
    try {
      return await Promise.race([
        this.passThrough(machineName, '/v1/commands/start', 'POST', body, limit).then((result) => {
          if (result.status !== 200) {
            const detail = result.body?.error;
            const error = new Error(typeof detail === 'string' && detail ? detail : 'no answer');
            error.machineAnswer = true;
            error.status = result.status;
            throw error;
          }
          return result.body;
        }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('machine timeout')), limit); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  async commandDecline(machineName, body) {
    const limit = this.commandStartTimeout || 10_000;
    let timer;
    try {
      return await Promise.race([
        this.passThrough(machineName, '/v1/commands/decline', 'POST', body, limit).then((result) => {
          if (result.status !== 200) {
            const detail = result.body?.error;
            const error = new Error(typeof detail === 'string' && detail ? detail : 'no answer');
            error.machineAnswer = true;
            error.status = result.status;
            throw error;
          }
          return result.body;
        }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('machine timeout')), limit); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  async commandCancel(machineName, body) {
    const limit = this.commandStartTimeout || 10_000;
    let timer;
    try {
      return await Promise.race([
        this.passThrough(machineName, '/v1/commands/cancel', 'POST', body, limit).then((result) => {
          if (result.status !== 200) {
            const detail = result.body?.error;
            const error = new Error(typeof detail === 'string' && detail ? detail : 'no answer');
            error.machineAnswer = true;
            error.status = result.status;
            throw error;
          }
          return result.body;
        }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('machine timeout')), limit); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  // Handoff git actions can take longer than ordinary machine calls; bound the whole call.
  handoff(machineName, input) {
    const limit = this.handoffTimeout || 120_000;
    return this.handoffWithinLimit(() => this.call(machineName, '/v1/handoff', 'POST', input, limit), limit);
  }

  async prepareHandoff(machineName, input) {
    const limit = this.handoffTimeout || 120_000;
    const send = await this.prepareCall(machineName, '/v1/handoff', 'POST', input, limit);
    return () => this.handoffWithinLimit(send, limit);
  }

  async handoffWithinLimit(send, limit) {
    let timer;
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("The machine didn't answer in time")), limit);
    });
    try {
      return await Promise.race([
        send().catch((error) => {
          if (error.message === 'machine timeout') throw new Error("The machine didn't answer in time");
          throw error;
        }),
        deadline,
      ]);
    } finally { clearTimeout(timer); }
  }

  async stream(machineName, suffix, method, readable) {
    const machine = await this.state.machine(machineName);
    const secret = await this.secret(machine);
    const url = new URL(this.url(machine, suffix));
    const transport = url.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
      const headers = { 'x-wheelchair-machine-secret': secret };
      if (readable?.headers?.['content-length']) headers['content-length'] = readable.headers['content-length'];
      if (readable?.headers?.['content-type']) headers['content-type'] = readable.headers['content-type'];
      const request = transport.request(url, { method, headers }, (response) => {
        resolve({ status: response.statusCode, headers: response.headers, body: response });
      });
      request.on('error', (error) => {
        error.machineConnection = true;
        reject(error);
      });
      if (readable) {
        readable.on('aborted', () => request.destroy());
        readable.on('error', (error) => request.destroy(error));
        readable.pipe(request);
      } else request.end();
    });
  }

  async authenticates(request) {
    const supplied = request.headers['x-wheelchair-machine-secret'];
    if (typeof supplied !== 'string') return false;
    for (const machine of Object.values(await this.state.machines())) {
      const expected = await this.secret(machine).catch(() => '');
      const a = Buffer.from(expected), b = Buffer.from(supplied);
      if (!a.length || a.length !== b.length) continue;
      if (crypto.timingSafeEqual(a, b)) return true;
    }
    return false;
  }

  // Unlike the ordinary boolean check, consultation authentication must bind the
  async privateSecret(machineName, body, timeout = 5000) {
    const limit = this.privateSecretTimeout || timeout;
    const result = await this.passThrough(machineName, '/v1/private-secret', 'POST', body, limit);
    if (result.status !== 200 || !result.body || typeof result.body !== 'object') {
      return { ok: false, error: result.body?.error || `machine returned HTTP ${result.status}` };
    }
    return result.body;
  }

  // caller to exactly one canonical registered machine.
  async authenticatedMachine(request) {
    const supplied = request.headers['x-wheelchair-machine-secret'];
    if (typeof supplied !== 'string') return null;
    const registry = await this.state.machines();
    const matches = new Set();
    const bytes = Buffer.from(supplied);
    const local = await this.state.resolveMachine(registry, 'hub');
    for (const [name, machine] of Object.entries(registry)) {
      const expected = Buffer.from(await this.secret(machine).catch(() => ''));
      if (!expected.length || expected.length !== bytes.length || !crypto.timingSafeEqual(expected, bytes)) continue;
      matches.add(local && machine.name && machine.name === local.name
        ? 'hub' : await require('./settings.js').canonicalMachine({ state: this.state }, name, registry));
    }
    return matches.size === 1 ? [...matches][0] : null;
  }
}

module.exports = { MachineClient, requestJson };
