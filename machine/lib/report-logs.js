'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { listKeyValues } = require('./project-keys');
const { readSharedKeys } = require('./shared-keys');
const { keyRanges } = require('./key-redact');

const defaults = { maxLines: 1000, maxBytes: 256 * 1024, maxLine: 16 * 1024, updateBytes: 64 * 1024, journalBytes: 20 * 1024 * 1024, timeout: 5000 };
const unavailable = timed => ({ status: 'unavailable', timed, lines: [], dropped: 0 });
async function tail(file, limit) {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const start = Math.max(0, size - limit), buffer = Buffer.alloc(size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    let text = buffer.subarray(0, bytesRead).toString('utf8');
    let dropped = 0;
    if (start) {
      const block = Buffer.alloc(65536); let offset = 0;
      while (offset < start) {
        const { bytesRead: n } = await handle.read(block, 0, Math.min(block.length, start - offset), offset);
        if (!n) break;
        for (let i = 0; i < n; i++) if (block[i] === 10) dropped++;
        offset += n;
      }
      const previous = Buffer.alloc(1); await handle.read(previous, 0, 1, start - 1);
      if (previous[0] !== 10) { const index = text.indexOf('\n'); text = index < 0 ? '' : text.slice(index + 1); dropped++; }
    }
    const lines = text.split('\n');
    if (lines.at(-1) === '') lines.pop();
    return { lines, dropped };
  } finally { await handle.close(); }
}
function journal(unit, opts, limits) {
  const deadline = opts.monotonic() + limits.timeout;
  return new Promise((resolve, reject) => {
    const args = ['--user', '-u', `wheelchair-${unit}.service`, '-o', 'json', '--all', '-n', String(limits.maxLines + 1), '--since', `@${Math.floor((opts.now() - 86400000) / 1000)}`, '--no-pager'];
    opts.execFile(opts.command, args, { timeout: limits.timeout, maxBuffer: limits.journalBytes, encoding: 'utf8', killSignal: 'SIGKILL' }, (error, stdout) => {
      if (error) return reject(error);
      try {
        const lines = []; let dropped = 0;
        for (const raw of stdout.split('\n')) {
          if (!raw) continue;
          const item = JSON.parse(raw), field = item.MESSAGE;
          if (!Array.isArray(field) && typeof field !== 'string') { dropped++; continue; }
          const message = Array.isArray(field) ? Buffer.from(field).toString('utf8') : field;
          const timestamp = Array.isArray(item.__REALTIME_TIMESTAMP) ? Buffer.from(item.__REALTIME_TIMESTAMP).toString() : item.__REALTIME_TIMESTAMP;
          const time = new Date(Number(timestamp) / 1000).toISOString();
          for (const line of message.split('\n')) lines.push(`${time} ${line}`);
        }
        if (lines.length) return resolve({ lines, dropped });
        const remaining = Math.ceil(deadline - opts.monotonic());
        if (remaining <= 0) return reject(new Error('journal deadline exceeded'));
        opts.execFile(opts.systemctl, ['--user', 'show', '-p', 'LoadState', '--value', `wheelchair-${unit}.service`], { timeout: remaining, maxBuffer: 65536, encoding: 'utf8', killSignal: 'SIGKILL' }, (checkError, state) => {
          if (checkError || state.trim() === 'not-found') return reject(checkError || new Error('unit unavailable'));
          resolve({ lines, dropped });
        });
      } catch (error) { reject(error); }
    });
  });
}
async function cap(lines, limits, transform = async line => line) {
  const kept = []; let bytes = 0, dropped = 0;
  for (let index = lines.length - 1; index >= 0; index--) {
    if (kept.length >= limits.maxLines || bytes >= limits.maxBytes) { dropped += index + 1; break; }
    const line = await transform(lines[index]);
    await new Promise(resolve => setImmediate(resolve));
    const size = Buffer.byteLength(line);
    if (size > limits.maxLine) { dropped++; continue; }
    if (bytes + size > limits.maxBytes) { dropped += index + 1; break; }
    kept.push(line); bytes += size;
  }
  return { status: 'ok', lines: kept.reverse(), dropped };
}
async function readSource(source, options = {}) {
  const opts = { platform: process.platform, home: os.homedir(), now: Date.now, monotonic: () => performance.now(), command: 'journalctl', systemctl: 'systemctl', execFile, ...options };
  const limits = { ...defaults, ...opts.limits }, timed = source !== 'update' && opts.platform === 'linux';
  try {
    let lines, dropped = 0;
    if (source === 'update') ({ lines, dropped } = await tail(path.join(opts.stateDir, 'auto-update.log'), limits.updateBytes));
    else if (opts.platform === 'darwin') ({ lines, dropped } = await tail(path.join(opts.home, 'Library', 'Logs', 'wheelchair', `${source}.log`), limits.journalBytes));
    else if (opts.platform === 'linux') ({ lines, dropped } = await journal(source, opts, limits));
    else return unavailable(false);
    const result = await cap(lines, limits, opts.transform);
    result.dropped += dropped;
    return { ...result, timed };
  } catch { return unavailable(timed); }
}
async function reportLogs(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['sources', 'texts'].includes(key))) throw Object.assign(new Error('invalid report request'), { status: 400 });
  const { sources = [], texts = [] } = input;
  if (!Array.isArray(sources) || sources.some(s => !['viewer', 'machine', 'update'].includes(s)) || !Array.isArray(texts) || texts.some(t => typeof t !== 'string')) throw Object.assign(new Error('invalid report request'), { status: 400 });
  if (texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0) > 2 * 1024 * 1024) throw Object.assign(new Error('report texts too large'), { status: 413 });
  let values;
  try { values = [...await listKeyValues(options.stateDir), ...Object.values((await readSharedKeys(options.stateDir)).keys)].filter(Boolean); }
  catch { throw Object.assign(new Error("saved keys on this machine can't be read"), { status: 503 }); }
  const matches = [];
  for (const text of texts) { matches.push(keyRanges(Buffer.from(text), values, options.searchOptions)); await new Promise(resolve => setImmediate(resolve)); }
  const result = {};
  for (const source of sources) {
    result[source] = await readSource(source, { ...options, transform: async line => keyRanges(Buffer.from(line), values, options.searchOptions).length ? '[filtered line: it may hold a saved key]' : line });
  }
  return { sources: result, matches, known: { home: options.home || os.homedir(), username: options.username || os.userInfo().username, hostname: options.hostname || os.hostname(), root: options.root } };
}
module.exports = { readSource, cap, tail, reportLogs };
