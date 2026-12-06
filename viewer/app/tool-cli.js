'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { execFileSync } = require('node:child_process');
const { NAME_RE, RESERVED, discover } = require('../../machine/lib/folder-tools');
const { toolEnv, runScript, installExitHandlers } = require('../../machine/lib/tool-run');
const { handshake } = require('../../machine/lib/mcp-stdio');
const { httpHandshake } = require('../../machine/lib/mcp-http');
const { defaultSocketPath, MAX_PROPOSAL_BYTES, validateProposal, validateCallArgs, callBroker } = require('../../machine/lib/private-secret');

const unreachable = "couldn't reach the machine service; the tool did not run";
const lost = "lost the connection to the machine before the tool's result arrived; the tool may already have run, so check before running it again";

function runRequest(urlText, token, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlText), payload = JSON.stringify(body);
    let connected = false, flushed = false;
    const fail = (error) => reject(new Error(!(connected && flushed) && ['ECONNREFUSED', 'ENOENT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND'].includes(error?.code) ? unreachable : lost));
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), 'x-wheelchair-session-token': token },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(Buffer.from(chunk)));
      res.on('aborted', () => reject(new Error(lost)));
      res.on('error', () => reject(new Error(lost)));
      res.on('end', () => resolve({ status: res.statusCode, output: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('socket', socket => { if (!socket.connecting) connected = true; else socket.once('connect', () => { connected = true; }); });
    req.on('finish', () => { flushed = true; });
    req.on('error', error => { if (!(connected && flushed)) fail(error); else reject(new Error(lost)); });
    req.end(payload);
  });
}

function onWsl() {
  try { return process.platform === 'linux' && /microsoft/i.test(fs.readFileSync('/proc/version', 'utf8')); }
  catch { return false; }
}

async function roots(request) {
  const token = process.env.WHEELCHAIR_SESSION_TOKEN;
  if (!token) {
    try { return { worktree: execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(), shared: null, keyed_unavailable: null, keyed_run: 'local' }; }
    catch { throw new Error('not inside a git checkout'); }
  }
  const origin = process.env.WHEELCHAIR_MACHINE_ORIGIN || 'http://127.0.0.1:7374';
  const base = process.env.WHEELCHAIR_MACHINE_URL || `${origin}/v1/agent`;
  const response = await request(`${base}/tools`, token, {});
  if (response.status < 200 || response.status >= 300) throw new Error(response.output || `machine request failed (${response.status})`);
  const value = JSON.parse(response.output);
  if (typeof value.worktree !== 'string' || !(value.shared_copy === null || typeof value.shared_copy === 'string')) throw new Error('invalid machine tools response');
  return { worktree: value.worktree, shared: value.shared_copy, keyed_unavailable: value.keyed_unavailable ?? null, keyed_run: value.keyed_run ?? 'local' };
}
async function main(args, io = {}) {
  const out = io.stdout || process.stdout;
  const [command, ...tail] = args;
  const override = Number(process.env.WHEELCHAIR_TOOL_CHECK_DEADLINE_MS);
  const deadline = Date.now() + (Number.isFinite(override) && override > 0 ? override : 30000);
  if (!['new', 'list', 'check', 'run', 'private-list', 'private-propose', 'private-call'].includes(command)) throw new Error('usage: wc.js tool <new|list|check|run|private-list|private-propose|private-call>');
  if (command === 'private-list') {
    if (tail.length && (tail.length !== 1 || tail[0] !== '--json')) throw new Error('usage: wc.js tool private-list [--json]');
    const res = await callBroker(defaultSocketPath(), 'list', {});
    if (!res.body.ok) throw new Error(res.body.error || 'private-list failed');
    if (tail[0] === '--json') { out.write(`${JSON.stringify(res.body)}\n`); return; }
    const tools = Array.isArray(res.body.tools) ? res.body.tools : [];
    if (!tools.length) { out.write('no approved private tools\n'); return; }
    for (const tool of tools) {
      const ops = (tool.operations || []).map(op => `${op.id}(${op.method} ${op.path})`).join(', ');
      const grant = tool.available ? `active${tool.grant_expires_at ? ` until ${new Date(tool.grant_expires_at).toISOString()}` : ''}` : 'no active key';
      out.write(`${tool.tool_id}\t${tool.revision}\t${tool.label}\t${tool.origin}\t${grant}${ops ? `\t${ops}` : ''}\n`);
    }
    return;
  }
  if (command === 'private-propose') {
    if (tail.length !== 2 || tail[0] !== '--file' || !tail[1] || tail[1].startsWith('--')) throw new Error('usage: wc.js tool private-propose --file <path>');
    const stat = await fs.promises.stat(tail[1]);
    if (!stat.isFile() || stat.size > MAX_PROPOSAL_BYTES) throw new Error('proposal file must be a regular file at most 64 KiB');
    let proposal;
    try { proposal = JSON.parse(await fs.promises.readFile(tail[1], 'utf8')); } catch { throw new Error('proposal file must contain valid JSON'); }
    validateProposal(proposal);
    const res = await callBroker(defaultSocketPath(), 'propose', proposal);
    if (!res.body.ok) throw new Error(res.body.error || 'private-propose failed');
    out.write(`${JSON.stringify(res.body)}\n`);
    return;
  }
  if (command === 'private-call') {
    const [toolId, revision, operationId, flag, rawInput] = tail;
    if (!toolId || !revision || !operationId || [toolId, revision, operationId].some(v => v.startsWith('--')) || (tail.length !== 3 && (tail.length !== 5 || flag !== '--input'))) {
      throw new Error('usage: wc.js tool private-call <tool_id> <revision> <operation_id> [--input <json>]');
    }
    let parsedInput;
    try { parsedInput = rawInput === undefined ? {} : JSON.parse(rawInput); } catch { throw new Error('--input must be a JSON object'); }
    const callArgs = validateCallArgs(parsedInput);
    let res;
    try {
      res = await callBroker(defaultSocketPath(), 'call', { tool_id: toolId, revision, operation_id: operationId, args: callArgs });
    } catch (error) {
      const unknownOutcome = Boolean(error.unknown_outcome);
      const payload = { ok: false, error: error.message || 'private-call failed', unknown_outcome: unknownOutcome };
      out.write(`${JSON.stringify(payload)}\n`);
      throw Object.assign(new Error(unknownOutcome ? `unknown upstream outcome: ${payload.error}` : payload.error), { exitCode: unknownOutcome ? 3 : 1 });
    }
    const body = res.body;
    if (body.ok) {
      if (!Number.isInteger(body.http_status) || typeof body.data_available !== 'boolean') {
        const payload = { ok: false, error: 'private secret service returned invalid call response', unknown_outcome: true };
        out.write(`${JSON.stringify(payload)}\n`);
        throw Object.assign(new Error(payload.error), { exitCode: 3 });
      }
      const payload = {
        ok: true,
        http_status: body.http_status,
        data_available: body.data_available,
        data: body.data_available ? (body.data ?? null) : null,
      };
      out.write(`${JSON.stringify(payload)}\n`);
      if (body.http_status >= 400) {
        throw Object.assign(new Error(`upstream returned HTTP ${body.http_status}`), { exitCode: 2 });
      }
      return;
    }
    const unknownOutcome = Boolean(body.unknown_outcome);
    const payload = {
      ok: false,
      error: body.error || 'private-call failed',
      unknown_outcome: unknownOutcome,
    };
    out.write(`${JSON.stringify(payload)}\n`);
    throw Object.assign(new Error(unknownOutcome ? `unknown upstream outcome: ${payload.error}` : payload.error), { exitCode: unknownOutcome ? 3 : 1 });
  }
  const { worktree, shared, keyed_unavailable, keyed_run } = await roots(command === 'run' ? runRequest : io.request);
  if (command === 'new') {
    const [name, ...flags] = tail;
    const usage = 'usage: wc.js tool new <name> --kind script|server [--lang node|python]';
    const options = {};
    for (let i = 0; i < flags.length; i += 2) {
      const flag = flags[i], value = flags[i + 1];
      if (!['--kind', '--lang'].includes(flag) || Object.hasOwn(options, flag) || !value || value.startsWith('--')) throw new Error(usage);
      options[flag] = value;
    }
    const kind = options['--kind'], lang = options['--lang'];
    if (!name || name.startsWith('--') || !['script', 'server'].includes(kind)) throw new Error(usage);
    if (lang !== undefined && kind === 'script') throw new Error('--lang is only supported with --kind server');
    if (lang !== undefined && !['node', 'python'].includes(lang)) throw new Error(`unsupported --lang "${lang}"; supported: node, python`);
    if (!NAME_RE.test(name || '') || name === RESERVED) throw new Error('invalid or reserved tool name');
    const dest = path.join(worktree, '.wheelchair', 'tools', name);
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    try { await fs.promises.mkdir(dest); } catch (e) { if (e.code === 'EEXIST') throw new Error(`tool folder already exists: ${dest}`); throw e; }
    const template = path.join(__dirname, '../../machine/templates/tools', kind === 'server' && lang === 'python' ? 'server-python' : kind);
    for (const file of await fs.promises.readdir(template)) {
      const source = path.join(template, file), content = (await fs.promises.readFile(source, 'utf8')).replaceAll('__NAME__', name);
      await fs.promises.writeFile(path.join(dest, file), content, { mode: (await fs.promises.stat(source)).mode });
    }
    if (kind === 'server' && lang !== 'python') await fs.promises.copyFile(path.join(__dirname, '../../machine/lib/mcp-stdio.js'), path.join(dest, 'mcp-stdio.js'));
    out.write(`${dest}\nNext: wc.js tool check ${name}\n`); return;
  }
  const found = await discover({ worktree, shared, path: process.env.PATH });
  if (command === 'list') {
    if (tail.length && (tail.length !== 1 || tail[0] !== '--json')) throw new Error('usage: wc.js tool list [--json]');
    const token = process.env.WHEELCHAIR_SESSION_TOKEN;
    let statuses = [], error = null;
    if (token && found.rows.some(row => row.tool?.keys.length)) {
      try {
        const origin = process.env.WHEELCHAIR_MACHINE_ORIGIN || 'http://127.0.0.1:7374';
        const base = process.env.WHEELCHAIR_MACHINE_URL || `${origin}/v1/agent`;
        const response = await io.request(`${base}/tool-keys`, token, {});
        if (response.status < 200 || response.status >= 300) throw new Error(response.output || `machine request failed (${response.status})`);
        const value = JSON.parse(response.output);
        if (!Array.isArray(value.tools)) throw new Error('invalid machine tool keys response');
        statuses = value.tools;
      } catch (e) { error = e.message; }
    }
    const rows = found.rows.map(row => {
      const status = statuses.find(item => item.name === row.name && item.source === row.source) || null;
      return { ...row, key_status: status, ...(row.tool?.keys.length ? { keyed_unavailable } : {}) };
    });
    if (tail.length) out.write(`${JSON.stringify(rows)}\n`);
    else for (const row of rows) {
      let suffix = '';
      if (row.tool?.keys.length) {
        if (keyed_unavailable) suffix = `needs keys, which ${keyed_unavailable}`;
        else if (!token) suffix = `keys: ${row.tool.keys.join(', ')} (key status unknown outside a session)`;
        else if (error || !row.key_status) suffix = `key status unavailable: ${error || 'tool missing from machine response'}`;
        else suffix = `keys: ${row.key_status.keys.map(key => `${key.name} ${key.set ? 'set' : key.reason && key.reason !== 'not set on this machine' ? key.reason : 'not set'}`).join(', ')}`;
      }
      out.write(`${row.name}\t${row.kind || '-'}\t${row.source}\t${row.status === 'ok' ? 'ok' : row.reason}${suffix ? `\t${suffix}` : ''}\n`);
    }
    return;
  }
  if (command === 'check') {
    if (tail.length > 1 || tail[0]?.startsWith('-')) throw new Error('usage: wc.js tool check [<name>]');
    const rows = tail.length ? found.rows.filter(row => row.name === tail[0] && row.status !== 'hidden') : found.rows;
    if (tail.length && !rows.length) throw new Error(`unknown tool: ${tail[0]}`);
    const controller = new AbortController();
    const abort = () => controller.abort();
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const handlers = new Map(signals.map(sig => [sig, () => { abort(); process.removeListener(sig, handlers.get(sig)); process.kill(process.pid, sig); }]));
    process.on('exit', abort);
    for (const sig of signals) process.on(sig, handlers.get(sig));
    const timer = setTimeout(abort, Math.max(0, deadline - Date.now()));
    let failed = false;
    try {
      for (const row of rows) {
        if (row.status !== 'ok') { out.write(`${row.name}: ${row.reason}\n`); failed = true; continue; }
        if (row.kind !== 'server') { out.write(`${row.name}: ok${row.tool.keys.length ? ' (validated without using keys)' : ''}\n`); continue; }
        const remote = row.tool.transport === 'http';
        if (remote && row.tool.windows === true && onWsl()) { out.write(`${row.name}: ok (Windows localhost HTTP tool — live check runs through the Windows forward at session start)\n`); continue; }
        const remaining = deadline - Date.now();
        if (remaining <= 0) { out.write(`${row.name}: check deadline exceeded\n`); failed = true; continue; }
        let result;
        if (remote) {
          const headers = Object.fromEntries(Object.entries(row.tool.headers || {}).filter(([, value]) => !value.includes('${')));
          // Time out just before the deadline's abort, which would skip closing the server's session.
          result = await httpHandshake({ url: row.tool.url, headers, timeoutMs: Math.max(1, remaining - 100), signal: controller.signal });
        } else {
          const [program, ...argv] = row.tool.start;
          const env = toolEnv(process.env, worktree);
          for (const key of row.tool.keys) delete env[key];
          result = await handshake({ command: program.includes('/') ? path.resolve(row.dir, program) : program, args: argv, cwd: row.dir, env, timeoutMs: remaining, signal: controller.signal });
        }
        if (!result.ok) { out.write(`${row.name}: ${result.error}\n${row.tool.keys.length ? 'it ran without its keys; that may be why\n' : ''}`); failed = true; }
        else out.write(`${row.name}: ${result.serverInfo?.name || '(unnamed server)'}${result.tools === null ? '' : ` tools: ${result.tools.join(', ')}`}${row.tool.keys.length ? ' (checked without its keys)' : ''}\n`);
      }
    } finally {
      clearTimeout(timer);
      process.removeListener('exit', abort);
      for (const sig of signals) process.removeListener(sig, handlers.get(sig));
    }
    if (failed) throw new Error('tool check failed');
    return;
  }
  const [name, flag, raw] = tail;
  if (!name || (tail.length !== 1 && (tail.length !== 3 || flag !== '--input'))) throw new Error('usage: wc.js tool run <name> [--input <json>]');
  let input; try { input = raw === undefined ? {} : JSON.parse(raw); } catch { throw new Error('--input must be a JSON object'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('--input must be a JSON object');
  const row = found.rows.find(r => r.name === name && r.status !== 'hidden');
  if (!row) throw new Error(`unknown tool: ${name}`);
  if (row.status !== 'ok') throw new Error(`${name}: ${row.reason}`);
  if (row.kind !== 'script') throw new Error('server tools must be used through MCP or check');
  if (row.tool.keys.length && keyed_run === 'machine') {
    const origin = process.env.WHEELCHAIR_MACHINE_ORIGIN || 'http://127.0.0.1:7374';
    const base = process.env.WHEELCHAIR_MACHINE_URL || `${origin}/v1/agent`;
    const response = await runRequest(`${base}/tools/run`, process.env.WHEELCHAIR_SESSION_TOKEN, { name, input, env: process.env });
    let result;
    try { result = JSON.parse(response.output); } catch { throw new Error(lost); }
    if (response.status !== 200) {
      if (result && typeof result.error === 'string') throw new Error(result.error);
      throw new Error(lost);
    }
    if (!result || typeof result.ok !== 'boolean' || typeof result.text !== 'string' || typeof result.stderr !== 'string' || !(result.code === null || Number.isInteger(result.code)) || !(result.signal === null || typeof result.signal === 'string') || typeof result.timed_out !== 'boolean' || typeof result.truncated !== 'boolean') throw new Error(lost);
    if (!result.ok) throw new Error(`tool failed (exit code ${result.code}, signal ${result.signal}${result.timed_out ? ', timed out' : ''})${result.stderr ? `: ${result.stderr}` : ''}`);
    out.write(result.text);
    return;
  }
  if (row.tool.keys.length) out.write('Ran without folder-tool keys; variables already in your environment were passed as usual. Keyed tools get their keys through MCP, from the next call in a session that offered them.\n');
  installExitHandlers();
  const result = await runScript({ dir: row.dir, tool: row.tool, input, env: toolEnv(process.env, worktree) });
  if (!result.ok) throw new Error(`tool failed (exit code ${result.code}, signal ${result.signal}${result.timedOut ? ', timed out' : ''})${result.stderr ? `: ${result.stderr}` : ''}`);
  out.write(result.text);
}
module.exports = { main };
