'use strict';
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const os = require('node:os');
const { spawnSync, execFile } = require('node:child_process');
const c = require('../common');
const home = dir => path.resolve(dir || c.home('KIMI_CODE_HOME', '.kimi-code'));
const trustTitle = /^[ \t]*Trust this (?:folder|project)\?[ \t]*\r?$/m;
function trustChoices(pane) {
  const title = trustTitle.exec(pane);
  if (!title) return null;
  const afterTitle = pane.slice(title.index + title[0].length);
  return /^[ \t]*([❯›])?[ \t]*Trust and continue[ \t]*\r?\n[ \t]*([❯›])?[ \t]*Exit[ \t]*\r?$/m.exec(afterTitle);
}

function inspectCli() {
  const found = spawnSync('sh', ['-c', 'command -v kimi'], { encoding: 'utf8' });
  if (found.error || found.signal || (found.status !== 0 && found.status !== 1 && found.status !== 127)) {
    const fallback = path.join(os.homedir(), '.kimi-code/bin/kimi');
    try { fs.accessSync(fallback, fs.constants.X_OK); return { executable: path.resolve(fallback), missing: false }; }
    catch { return { executable: null, missing: false }; }
  }
  const candidate = found.status === 0 ? found.stdout.trim() : path.join(os.homedir(), '.kimi-code/bin/kimi');
  if (!candidate) return { executable: null, missing: false };
  try {
    fs.accessSync(candidate, fs.constants.X_OK);
    return { executable: path.resolve(candidate), missing: false };
  } catch (error) {
    return { executable: null, missing: error?.code === 'ENOENT' || error?.code === 'ENOTDIR' };
  }
}
function resolveCli() { return inspectCli().executable; }
function readConfig(dir) {
  let text;
  try { text = fs.readFileSync(path.join(home(dir), 'config.toml'), 'utf8'); }
  catch (e) { return e.code === 'ENOENT' ? {} : { problem: "Kimi Code's config.toml can't be read" }; }
  if (text.includes('"""') || text.includes("'''")) return { problem: "Kimi Code's config.toml has multi-line strings wheelchair can't read" };
  const result = {}; let table = '', depth = 0;
  // TOML basic strings ("…", with \ escapes) and literal strings ('…', no escapes) hide brackets and #.
  const scan = (raw, onChar) => {
    let quote = '', escaped = false;
    for (let i = 0; i < raw.length; i++) {
      const char = raw[i];
      if (quote === '"' && escaped) { escaped = false; continue; }
      if (quote === '"' && char === '\\') { escaped = true; continue; }
      if (quote) { if (char === quote) quote = ''; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (onChar(char, i) === false) return;
    }
  };
  const bracketDelta = raw => {
    let delta = 0;
    scan(raw, char => { if (char === '#') return false; if (char === '[') delta++; else if (char === ']') delta--; });
    return delta;
  };
  for (const line of text.split(/\r?\n/)) {
    if (depth > 0) { depth += bracketDelta(line); continue; }
    const header = line.match(/^\s*\[([^\[\]]+)\]\s*(?:#.*)?$/);
    if (header) { table = header[1].trim(); continue; }
    if (/^\s*\[\[/.test(line)) { table = null; continue; }
    const kv = line.match(/^\s*([\w-]+)\s*=\s*(.*)$/); if (!kv) continue;
    let raw = kv[2];
    scan(kv[2], (char, i) => { if (char === '#') { raw = kv[2].slice(0, i); return false; } });
    const valueDepth = bracketDelta(raw);
    if (valueDepth > 0) { depth = valueDepth; continue; }
    let value; try { value = JSON.parse(raw.trim()); } catch { continue; }
    if (!table && table !== null && kv[1] === 'default_model' && typeof value === 'string') result.default_model = value;
    if (table === 'providers."managed:kimi-code".oauth' && ['key', 'oauth_host'].includes(kv[1]) && typeof value === 'string') result[kv[1]] = value;
  }
  return result;
}
function loginStatus(dir) {
  const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  const config = readConfig(dir), credentials = path.join(home(dir), 'credentials'); let authenticated = false;
  if (config.problem) { try { authenticated = fs.readdirSync(credentials).some(f => f.endsWith('.json') && isFile(path.join(credentials, f))); } catch {} }
  else if (/^oauth\/[A-Za-z0-9._-]+$/.test(config.key || '')) authenticated = isFile(path.join(credentials, `${config.key.slice(6)}.json`));
  if (config.problem) return { logged_in: false, authenticated, problem: config.problem };
  let global = false; try { global = new URL(config.oauth_host).hostname === 'auth.kimi.ai'; } catch {}
  return { logged_in: authenticated && global, authenticated, ...(authenticated && !global ? { problem: "signed in to Kimi's China region; log in again" } : {}) };
}
const USAGE_URL = 'https://api.kimi.ai/coding/v1/usages';
async function usageProbe(dir, { timeout = 10000, url = USAGE_URL } = {}) {
  if (!loginStatus(dir).logged_in) throw new Error('Kimi Code is not signed in');
  let token, expires;
  try {
    const key = readConfig(dir).key;
    if (!/^oauth\/[A-Za-z0-9._-]+$/.test(key || '')) throw new Error();
    const credential = JSON.parse(fs.readFileSync(path.join(home(dir), 'credentials', `${key.slice(6)}.json`), 'utf8'));
    token = credential.access_token; expires = credential.expires_at;
    if (typeof token !== 'string' || !token.trim() || typeof expires !== 'number' || !Number.isFinite(expires)) throw new Error();
  } catch { throw new Error("Kimi Code's login can't be read"); }
  if (expires * 1000 <= Date.now() + 30000) throw new Error("Kimi Code's login key has expired; it renews the next time Kimi Code runs");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeout, 10000));
  let response, body;
  try {
    response = await fetch(url, { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'error', signal: controller.signal });
    if (!response.ok) throw new Error(`Kimi usage request failed (HTTP ${response.status})`);
    body = await response.text();
  } catch (error) {
    if (response && !response.ok) throw new Error(`Kimi usage request failed (HTTP ${response.status})`);
    throw new Error('Kimi usage request failed');
  } finally { clearTimeout(timer); }
  let data;
  try { data = JSON.parse(body); } catch { throw new Error('invalid usage response'); }
  if (!data?.usages || typeof data.usages !== 'object' || Array.isArray(data.usages)) throw new Error('invalid usage response');
  const window = entry => {
    if (!entry || !['number', 'string'].includes(typeof entry.used_ratio) || (typeof entry.used_ratio === 'string' && !entry.used_ratio.trim())) return null;
    const ratio = Number(entry.used_ratio);
    if (!Number.isFinite(ratio) || typeof entry.reset_time !== 'string' || !entry.reset_time.trim()) return null;
    const reset = Date.parse(entry.reset_time);
    if (!Number.isFinite(reset)) return null;
    return { used: Math.min(ratio * 100, 100), resets_at: new Date(reset).toISOString() };
  };
  const five_hour = window(data.usages.limit_5h), week = window(data.usages.limit_7d);
  if (!five_hour && !week) throw new Error('no usage windows');
  return { five_hour, week, ...([five_hour, week].some(w => w && w.used >= 100) ? { reached: true } : {}) };
}
function compatibleWire(meta) {
  if (meta?.type !== 'metadata') return false;
  const parseVersion = value => typeof value === 'string' && /^\d+(?:\.\d+)*$/.test(value) ? value.split('.').map(BigInt) : null;
  const parts = parseVersion(meta.protocol_version);
  const min = meta.min_protocol_version === undefined ? [1n, 0n] : parseVersion(meta.min_protocol_version);
  const ceiling = [1n, 5n];
  let comparison = 0;
  if (min) for (let i = 0; i < Math.max(min.length, ceiling.length); i++) {
    const left = min[i] ?? 0n, right = ceiling[i] ?? 0n;
    if (left !== right) { comparison = left < right ? -1 : 1; break; }
  }
  return !!(parts && parts[0] === 1n && min && comparison <= 0);
}
function internalAgentSource(session) {
  const file = session.source_transcript, id = session.kimi_session_id, log = session.kimi_log_id;
  if (typeof file !== 'string' || !path.isAbsolute(file) || !id || !log || !Number.isInteger(log.dev) || !Number.isInteger(log.ino)) return null;
  const rel = path.relative(path.join(home(session.account_dir), 'sessions'), file).split(path.sep);
  const safe = value => typeof value === 'string' && value !== '.' && value !== '..' && /^[A-Za-z0-9_-]+$/.test(value);
  if (rel.length !== 5 || !safe(rel[0]) || !safe(rel[1]) || rel[1] !== id || rel[2] !== 'agents' || rel[3] !== 'main' || rel[4] !== 'wire.jsonl') return null;
  const candidate = parts => Array.isArray(parts) && parts.length === 2 && safe(parts[0]) && parts[0] !== 'main' && parts[1] === 'wire.jsonl';
  return {
    root: path.dirname(path.dirname(file)), scope: home(session.account_dir), key: JSON.stringify([log.dev, log.ino]), depth: 2, anchor: { file, dev: log.dev, ino: log.ino }, candidate,
    identify(row, parts) { return candidate(parts) && compatibleWire(row) ? { child_id: parts[0] } : null; },
    evidence(row, child) {
      if (!child || !safe(child.child_id) || row?.agentId !== child.child_id || !Number.isInteger(row.turnId) || typeof row.time !== 'number' || !Number.isFinite(row.time)) return null;
      const date = new Date(row.time); if (!Number.isFinite(date.getTime())) return null;
      let state;
      if (row.type === 'turn.prompt') state = 'working';
      else if (row.type === 'turn.ended') state = ['completed', 'cancelled', 'failed'].includes(row.reason) ? 'finished' : 'unknown';
      else return null;
      return { state, at: date.toISOString(), run_id: String(row.turnId) };
    }
  };
}
const bindings = new Map();
function marker(value, name) {
  if (typeof value === 'string') return value.startsWith('[wc:role]') && value.split(/\r?\n/).includes(`Session: ${name}`);
  return value && typeof value === 'object' && Object.values(value).some(v => marker(v, name));
}
function userPromptText(input) {
  if (typeof input === 'string') return input;
  if (Array.isArray(input)) return input.filter(part => part?.type === 'text').map(part => part.text).join('');
  return '';
}
function normalizeKimiText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').trim();
}
function isKimiFooterLine(line) {
  return /^\s*[╰└─━═]{2,}/.test(line) ||
    /^\s*(?:Ask When Needed|Never Ask)\b/i.test(line) ||
    /^\s*context:\s*\d+%/i.test(line) ||
    /^\s*[•●⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s*(?:Working|Thinking|Running)\b/i.test(line);
}
function inspectKimiComposer(pane) {
  if (typeof pane !== 'string' || !pane.trim() || trustTitle.test(pane) || module.exports.promptText(pane)) {
    return { focused: false, empty: false };
  }
  const lines = pane.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = /^\s*│\s*>(.*)$/.exec(lines[i]);
    if (!match) continue;
    const first = match[1].replace(/\s*│\s*$/, '').trimEnd();
    const parts = [first.replace(/^\s+/, '')];
    let footerIdx = lines.length;
    for (let j = i + 1; j < lines.length; j++) {
      if (isKimiFooterLine(lines[j])) { footerIdx = j; break; }
      const cleaned = lines[j].replace(/^\s*│\s?/, '').replace(/\s*│\s*$/, '').trimEnd();
      parts.push(cleaned);
    }
    while (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop();
    const raw = parts.join('\n').trim();
    if (!raw) return { focused: true, empty: true };
    if (/\[pasted?(?:\s+content|\s+#\d+)?[^\]]*\]/i.test(raw)) {
      return { focused: true, empty: false, pasteIndicator: true, paste_text: raw };
    }
    if (/…\s*$/.test(raw)) {
      return { focused: true, empty: false, draft: raw, truncated: true };
    }
    const hasFooter = footerIdx < lines.length &&
      lines.slice(footerIdx).some(line => /^\s*(?:Ask When Needed|Never Ask)\b/i.test(line) || /^\s*context:\s*\d+%/i.test(line));
    let wrappedPaste;
    if (hasFooter && parts.length > 1) {
      if (parts.slice(1).every(line => /^ {2}\S/.test(line)) && !parts.slice(1).some(line => /^ {3}/.test(line))) {
        wrappedPaste = parts.map(line => line.trimStart()).join(' ');
      } else if (parts.slice(1).every(line => line === '' || /^ {2}/.test(line))) {
        wrappedPaste = [parts[0], ...parts.slice(1).map(line => line.replace(/^ {2}/, ''))].join('\n').trim();
      }
    }
    return { focused: true, empty: false, draft: raw, ...(wrappedPaste !== undefined ? { wrappedPaste } : {}) };
  }
  return { focused: false, empty: false };
}
function lastCompleteRowOffset(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return null;
    if (stat.size === 0) return { dev: stat.dev, ino: stat.ino, boundary_offset: 0 };
    const chunkSize = 64 * 1024;
    const buf = Buffer.alloc(Math.min(chunkSize, stat.size));
    let pos = stat.size;
    while (pos > 0) {
      const start = Math.max(0, pos - buf.length);
      const len = pos - start;
      let read = 0;
      while (read < len) {
        const n = fs.readSync(fd, buf, read, len - read, start + read);
        if (!n) break;
        read += n;
      }
      const idx = buf.subarray(0, read).lastIndexOf(0x0a);
      if (idx >= 0) return { dev: stat.dev, ino: stat.ino, boundary_offset: start + idx + 1 };
      pos = start;
    }
    return { dev: stat.dev, ino: stat.ino, boundary_offset: 0 };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}
function mapKimiTurnEnd(row, file) {
  let event = { type: 'turn-ended', turn_id: row.turnId, transcript_path: file };
  if (row.reason === 'cancelled') event.interrupted = true;
  else if (row.reason === 'failed') {
    let error = row.error, messages = [], codes = [];
    if (typeof error === 'string') messages.push(error);
    else for (let e = error; e && typeof e === 'object'; e = e.cause) { if (e.message) messages.push(String(e.message)); if (e.code) codes.push(String(e.code)); if (typeof e.cause === 'string') messages.push(e.cause); }
    const message = (typeof error === 'object' && error?.code ? `[${error.code}] ` : '') + (messages.join(': ') || 'Kimi Code turn failed');
    event = { ...event, type: codes.some(code => /rate_limit|quota/i.test(code)) || /quota|rate.?limit|429|too many requests/i.test(message) ? 'limit-hit' : 'turn-failed', error: message };
  } else if (row.reason !== 'completed') event = { ...event, type: 'turn-failed', error: `Kimi Code turn ended (${row.reason})` };
  return event;
}
async function scanKimiWire(file, expectedIdentity) {
  const handle = await fsp.open(file, 'r').catch(() => null);
  if (!handle) return null;
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return null;
    if (Number.isInteger(expectedIdentity?.dev) && stat.dev !== expectedIdentity.dev) return null;
    if (Number.isInteger(expectedIdentity?.ino) && stat.ino !== expectedIdentity.ino) return null;
    if (Number.isInteger(expectedIdentity?.boundary_offset) && stat.size < expectedIdentity.boundary_offset) return null;
    const data = await handle.readFile();
    const lastNl = data.lastIndexOf(0x0a);
    if (lastNl < 0) return { stat, records: [], compatible: false };
    const endOffset = lastNl + 1;
    const records = [];
    let start = 0;
    while (start < endOffset) {
      const nl = data.indexOf(0x0a, start);
      if (nl < 0 || nl >= endOffset) break;
      const raw = data.subarray(start, nl).toString('utf8').trim();
      if (raw) {
        try { records.push({ row: JSON.parse(raw), start, end: nl + 1 }); } catch {}
      }
      start = nl + 1;
    }
    const meta = records.find(r => r.row?.type === 'metadata')?.row;
    const compatible = Boolean(meta && compatibleWire(meta));
    return { stat, records, compatible };
  } catch {
    return null;
  } finally {
    await handle.close().catch(() => {});
  }
}
async function findTranscript(session, dir, { strict = false } = {}) {
  if (session.source_transcript) return session.source_transcript;
  const earlier = bindings.get(session);
  if (earlier) {
    if (!strict) return earlier;
    // A live scan can skip inaccessible paths. Only a positive binding can be shared with Archive.
    const found = await earlier;
    if (found) return found;
  }
  const run = (async () => {
    const root = path.join(home(dir), 'sessions');
    const native = session.transport === 'native';
    if (native && !session.kimi_session_id) return null;
    let inaccessible;
    const failed = error => { if (strict && error.code !== 'ENOENT') inaccessible ||= error; };
    const dirs = async p => fs.promises.readdir(p, { withFileTypes: true }).catch(error => { failed(error); return []; });
    for (const work of await dirs(root)) {
      if (!work.isDirectory()) continue;
      for (const id of await dirs(path.join(root, work.name))) {
        if (!id.isDirectory() || (native && id.name !== session.kimi_session_id)) continue;
        const file = path.join(root, work.name, id.name, 'agents/main/wire.jsonl');
        let handle;
        try {
          if (native && await fsp.realpath(file) !== path.join(await fsp.realpath(root), work.name, id.name, 'agents/main/wire.jsonl')) continue;
          handle = await fs.promises.open(file, 'r');
          const stat = await handle.stat();
          if (stat.mtimeMs < Date.parse(session.created_at)) continue;
          const text = await handle.readFile('utf8');
          const rows = text.split('\n').map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
          const meta = rows.find(row => row.type === 'metadata');
          if (!meta) continue;
          const compatible = compatibleWire(meta);
          if (!compatible) {
            if (rows.some(row => marker(row, session.name))) throw Object.assign(new Error(`Kimi Code's log format changed (protocol ${meta.protocol_version}); update wheelchair`), { kimiFatal: true });
            continue;
          }
          const prompt = rows.find(row => row.type === 'turn.prompt' && row.origin?.kind === 'user');
          const userText = prompt && userPromptText(prompt.input);
          // Paged handoffs omit the session line. Only the exact ACP
          // conversation directory can bind a native transcript.
          if (prompt && userText.startsWith('[wc:role]') && (native || userText.split(/\r?\n/).includes(`Session: ${session.name}`)) && !session.source_transcript) {
            Object.assign(session, { source_transcript: file, kimi_session_id: id.name, kimi_log_id: { dev: stat.dev, ino: stat.ino } });
            return file;
          }
        } catch (error) { if (error.kimiFatal) throw error; failed(error); }
        finally { if (handle) await handle.close(); }
      }
    }
    if (inaccessible && !session.source_transcript) throw inaccessible;
    return session.source_transcript || null;
  })();
  bindings.set(session, run);
  try { return await run; } finally { if (bindings.get(session) === run) bindings.delete(session); }
}
const poller = {
  async kimiBinding(session) {
    try {
      const had = session.source_transcript;
      const file = await findTranscript(session, session.account_dir);
      if (!had && file) await this.persistSessions();
      return file;
    } catch (error) {
      if (!error.kimiFatal) throw error;
      await this.fatalKimi(session, error.message); return null;
    }
  },
  async kimiSpoolWaiting(session) {
    const dir = path.join(this.stateDir, 'spool', 'events');
    for (const file of await fsp.readdir(dir).catch(() => [])) {
      if (!file.endsWith('.json')) continue;
      const item = await fs.promises.readFile(path.join(dir, file), 'utf8').then(JSON.parse).catch(() => ({}));
      if (item.session === session.name) return true;
    }
    return false;
  },
  /**
   * Narrow poller-to-service API:
   * - `turnPoller.call(service, 'kimi', { sessionName? })`: when `sessionName` is
   *   provided, targets that exact session (including `status === 'stopped'`) for
   *   unread completion discovery without inventing a file binding or calling `fatalKimi`.
   *   Targeted service calls run during Stop or confirmed pane-loss reconciliation
   *   with the session mutation lock held.
   * - Calls `this.hook(session.name, event, { connectorCursor, stoppedReconcile? })`
   *   with deterministic `event.source_id` (namespaced by session, launch, pane,
   *   bound file dev/ino, row offset, and turnId) and `connectorCursor`:
   *   `{ kimi_last_turn, kimi_offset, kimi_log_id, kimi_source_id, row_start, row_end, file, dev, ino }`.
   *   T8's `hook()` may atomically persist `connectorCursor` and the prepared event;
   *   legacy `hook()` callers that ignore the 3rd arg fall back to updating
   *   `kimi_last_turn` / `kimi_offset` and calling `this.persistSessions()`.
   */
  async turnPoller(cli, options = {}) {
    const targetName = typeof options?.sessionName === 'string' && options.sessionName ? options.sessionName : null;
    if (!targetName && this.kimiPolling) return;
    if (!targetName) this.kimiPolling = true;
    try {
      const sessions = targetName
        ? (this.sessions[targetName] ? [this.sessions[targetName]] : [])
        : Object.values(this.sessions);
      for (const session of sessions) {
        const targetedStopped = Boolean(targetName && session.name === targetName && session.status === 'stopped');
        if (session.cli !== cli || session.transport === 'native') continue;
        if (!targetedStopped && session.status === 'stopped') continue;
        if (!targetedStopped && session.end_reason) { await this.stopFatal(session); continue; }
        if (!targetedStopped && session.status !== 'ready') continue;
        const file = await this.bindTranscript(session);
        if (!targetedStopped && session.end_reason) continue;
        if (!file) {
          if (!targetedStopped && Date.now() - Date.parse(session.ready_at) >= 120000) await this.fatalKimi(session, "Couldn't find Kimi Code's log for this session");
          continue;
        }
        let data, stat, handle, ioError, otherError;
        const offset = session.kimi_offset || 0;
        try { handle = await fsp.open(file, 'r'); } catch (error) { ioError = error; }
        if (handle) {
          try {
            try { stat = await handle.stat(); } catch (error) { ioError = error; }
            if (!ioError && stat.dev === session.kimi_log_id?.dev && stat.ino === session.kimi_log_id?.ino && stat.size >= offset) {
              let buffer;
              try { buffer = Buffer.alloc(stat.size - offset); } catch (error) { otherError = error; }
              if (buffer) {
                try { const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset); data = buffer.subarray(0, bytesRead); }
                catch (error) { ioError = error; }
              }
            }
          } finally { await handle.close().catch(error => this.log(error)); }
        }
        if (otherError) { this.log(otherError); continue; }
        if (ioError) {
          if (!targetedStopped) {
            if (session.kimi_missing_since === undefined) { session.kimi_missing_since = Date.now(); await this.persistSessions(); }
            if (Date.now() - session.kimi_missing_since >= 30000) await this.fatalKimi(session, "Kimi Code's log for this session disappeared or was replaced");
          }
          continue;
        }
        try {
          if (!data) {
            if (!targetedStopped) await this.fatalKimi(session, "Kimi Code's log for this session disappeared or was replaced");
            continue;
          }
          if (!targetedStopped && session.kimi_missing_since !== undefined) { delete session.kimi_missing_since; await this.persistSessions(); }
          const end = data.lastIndexOf(10);
          if (end < 0 || await this.spoolWaiting(session)) continue;
          const records = [];
          let start = 0;
          while (start <= end) {
            const nl = data.indexOf(10, start);
            if (nl < 0 || nl > end) break;
            const raw = data.subarray(start, nl).toString('utf8').trim();
            if (raw) {
              try { records.push({ row: JSON.parse(raw), start: offset + start, end: offset + nl + 1 }); } catch {}
            }
            start = nl + 1;
          }
          const turns = records
            .filter(rec => rec.row?.type === 'turn.ended' && rec.row.agentId === 'main' && Number.isInteger(rec.row.turnId) && (session.kimi_last_turn === undefined || rec.row.turnId > session.kimi_last_turn))
            .sort((a, b) => a.row.turnId - b.row.turnId);
          const launch = session.launch_id || session.instance_id || session.created_at || session.name;
          const paneGen = session.pane_generation ?? 1;
          let handedOffAll = true;
          for (let idx = 0; idx < turns.length; idx++) {
            const { row, start: rowStart, end: rowEnd } = turns[idx];
            if (session.kimi_last_turn !== undefined && row.turnId <= session.kimi_last_turn) continue;
            if (await this.spoolWaiting(session)) { handedOffAll = false; break; }
            const source_id = `kimi:${session.name}:${launch}:p${paneGen}:${stat.dev}:${stat.ino}:${rowStart}:${row.turnId}`;
            const event = { ...mapKimiTurnEnd(row, file), source_id };
            const isLast = idx === turns.length - 1;
            const connectorCursor = {
              kimi_last_turn: row.turnId,
              kimi_offset: isLast ? offset + end + 1 : (session.kimi_offset || 0),
              kimi_log_id: { dev: stat.dev, ino: stat.ino },
              kimi_source_id: source_id,
              row_start: rowStart,
              row_end: rowEnd,
              file,
              dev: stat.dev,
              ino: stat.ino,
            };
            await this.hook(session.name, event, {
              connectorCursor,
              ...(targetName ? { stoppedReconcile: true } : {}),
            });
            if (session.kimi_last_turn === undefined || session.kimi_last_turn < row.turnId) {
              session.kimi_last_turn = row.turnId;
              await this.persistSessions();
            }
          }
          if (handedOffAll && !await this.spoolWaiting(session) && (session.kimi_offset || 0) < offset + end + 1) {
            session.kimi_offset = offset + end + 1;
            await this.persistSessions();
          }
        } catch (error) { this.log(error); }
      }
    } finally { if (!targetName) this.kimiPolling = false; }
  }
};
function unsupportedServerWarnings(context) {
    const warnings = [];
    if (context.tools && context.mcp?.names.length) warnings.push({ names: [...context.mcp.names], text: "project tools aren't supported on Kimi Code yet; this agent runs without them" });
    const serverNames = context.tools ? (context.extraServers || []).filter(extra => extra.folder === 'server').map(extra => extra.name) : [];
    if (serverNames.length) warnings.push({ names: serverNames, text: `server tools don't work on Kimi Code: ${serverNames.join(', ')}` });
    return warnings;
}
module.exports = {
  native: require('./native'),
  nativeServers(session, context) { return { servers: null, names: [], loaded: [], warnings: unsupportedServerWarnings(context) }; },
  nativeIdentity: conversation => ({ kimi_session_id: conversation }),
  messageStartRecoverDraftMismatch: true,
  internalAgentSource,
  shellToolsOnly() { return true; },
  keyedToolsByMachine() { return true; },
  checkVersion: (service, executable) => module.exports.checkKimiVersion.call(service, executable),
  versionStatus(service, login) { const { executable, missing } = inspectCli(); if (!executable) return { installed: false, logged_in: false, ...(missing ? { tool_observation: 'missing' } : {}) }; let mtime; try { mtime = fs.statSync(executable).mtimeMs; } catch (error) { return { installed: false, logged_in: false, ...(error?.code === 'ENOENT' || error?.code === 'ENOTDIR' ? { tool_observation: 'missing' } : {}) }; } service.checkVersion('kimi'); return module.exports.kimiVersionStatus(service.kimiVersions.get(JSON.stringify([executable, mtime])), login); },
  launchPath: service => module.exports.kimiLaunchPath.call(service),
  launchContext: async service => ({ kimiExecutable: (await service.launchPath('kimi')).executable }),
  checkKimiVersion(executable = resolveCli()) {
    if (!executable) return Promise.resolve();
    let mtime; try { mtime = fs.statSync(executable).mtimeMs; } catch { return Promise.resolve(); }
    this.kimiVersions ||= new Map();
    const key = JSON.stringify([executable, mtime]);
    if (!this.kimiVersions.has(key)) {
      const entry = {};
      entry.promise = new Promise(resolve => execFile(executable, ['--version'], { timeout: this.options?.kimiVersionTimeoutMs ?? 5000 }, (error, stdout, stderr) => {
        entry.output = stdout.trim() || stderr.trim() || 'no output';
        entry.failed = !!error;
        resolve(entry);
      }));
      this.kimiVersions.set(key, entry);
    }
    return this.kimiVersions.get(key).promise;
  },
  async kimiLaunchPath() {
    const executable = resolveCli();
    if (!executable) (() => { throw Object.assign(new Error('Kimi Code is not installed'), { status: 400 }); })();
    let mtime; try { mtime = fs.statSync(executable).mtimeMs; } catch { (() => { throw Object.assign(new Error('Kimi Code is not installed'), { status: 400 }); })(); }
    await module.exports.checkKimiVersion.call(this, executable);
    const entry = this.kimiVersions?.get(JSON.stringify([executable, mtime]));
    if (!entry || entry.output === undefined) (() => { throw Object.assign(new Error('Kimi Code is not installed'), { status: 400 }); })();
    const status = module.exports.kimiVersionStatus(entry, { logged_in: false });
    if (status.problem) (() => { throw Object.assign(new Error(status.problem), { status: 400 }); })();
    return { executable };
  },
  kimiVersionStatus(entry, login) {
    if (!entry || entry.output === undefined) return { installed: true, logged_in: false, problem: "Checking Kimi Code's version" };
    const output = entry.output;
    const firstLine = output.split(/\r?\n/, 1)[0].replace(/^(?:kimi-code|kimi code|kimi)(?:\s+|,\s*)/i, '').replace(/^version\s+/i, '');
    const match = (firstLine.split(/\s+/)[0] || '').match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
    const valid = !entry.failed && match && (Number(match[1]) > 2 || Number(match[1]) === 2 && (Number(match[2]) > 6 || Number(match[2]) === 6 && (Number(match[3]) > 3 || Number(match[3]) === 3 && !match[4])));
    const tool_observation = !entry.failed && match && c.strictSemver(firstLine.replace(/^v/, '')) && firstLine === firstLine.split(/\s+/)[0] && !/[\r\n]/.test(output.trim()) ? (valid ? 'ready' : 'outdated') : undefined;
    return { installed: true, logged_in: !!valid && login.logged_in, version: output, ...(tool_observation ? { tool_observation } : {}), ...(!valid ? { problem: `Kimi Code 2.6.3 or newer is needed (found ${output})` } : {}) };
  },
  validTranscript: (session, stat, offset) => stat.dev === session.kimi_log_id?.dev && stat.ino === session.kimi_log_id?.ino && stat.size >= offset && !session.end_reason,
  turnPoller: poller.turnPoller, bindTranscript: poller.kimiBinding, spoolWaiting: poller.kimiSpoolWaiting,
  recognizePane(text) {
    return (/^\s*(?:Ask When Needed|Never Ask)\b/im.test(text) && /^\s*context:\s*\d+%/im.test(text)) || Boolean(trustChoices(text));
  },
  restartLossReason: () => 'Lost track of this Kimi Code session after a machine restart; restart it',

  stepVocabulary: c.stepVocabularies.codexStyle,
  resolveCli, readConfig, loginStatus, usageProbe,
  loginEnv: dir => ({ KIMI_CODE_HOME: home(dir) }),
  signInEnv: ['KIMI_', 'MOONSHOT_'],
  seed(dir, id) { c.seed(dir, home(), 'AGENTS.md', 'kimi', id); }, prepare() {},
  loginResult: record => record.result,
  loginState(record, pane, captured, { liveTmux, account }) {
    const authenticated = module.exports.loginStatus(record.dir).authenticated;
    const marker = pane.match(/__wc_login_exit (\d+)/);
    if (marker) return record.result = { state: marker[1] === '0' && authenticated ? 'done' : 'failed', url: null, code: null, wantsCode: false, logged_in: authenticated };
    if (!captured) { const live = liveTmux(); if (live && !live.has(`wc-login-${account}`)) return record.result = { state: 'failed', url: null, code: null, wantsCode: false, logged_in: authenticated }; return { state: 'waiting', url: null, code: null, wantsCode: false, logged_in: authenticated }; }
    const parsed = module.exports.parseLogin(pane); return { state: parsed ? 'waiting' : 'starting', url: parsed?.url || null, code: parsed?.code || null, wantsCode: false, logged_in: authenticated };
  },
  loginCommand() { const cli = resolveCli(); if (!cli) throw new Error('Kimi Code is not installed'); return [cli, 'login', '--region', 'global']; }, loginPrompt: null,
  parseLogin(pane) { const url = pane.match(/Opening browser for Kimi device login:\s*(https?:\/\/\S+)/)?.[1]; const code = pane.match(/paste the URL above and enter code:\s*(\S+)/i)?.[1]; return url && code ? { url, code, wantsCode: false } : null; },
  loginDone() { return false; },
  command(input, session, worktree, context) {
    if (session?.project_lead_helper === true) {
      throw Object.assign(new Error('project-chat researcher helpers require a provider with enforced read-only mode (codex, claude, or openrouter)'), { status: 400 });
    }
    const warnings = unsupportedServerWarnings(context);
    return { loaded: [], ...(warnings.length ? { warnings } : {}), argv: [context.kimiExecutable || resolveCli(), session.permission_mode === 'bypass' ? '--auto' : '--yolo', ...(input.model ? ['--model', input.model] : [])] };
  },
  firstMessage(input, promptPath, name) { return `[wc:role] Role: ${input.role}\nSession: ${name}\nRead ${promptPath} before responding: it holds your role rules and card rules. Read it again only if it is no longer in your context.\n\n${input.brief || input.first_message || ''}`; },
  readyText(session, pane) { return /│\s*>/.test(pane) && pane.includes('context:') && !trustTitle.test(pane); },
  answerPrompts(session, pane) {
    const [, trustSelected, exitSelected] = trustChoices(pane) || [];
    if (trustSelected && !exitSelected) return { step: 'trust', keys: ['Enter'] };
    if (exitSelected && !trustSelected) return { step: 'trust-select', keys: ['Up'] };
    return null;
  },
  promptText(pane) {
    if (/│\s*>/.test(pane)) return false;
    const lines = pane.split('\n').filter(line => line.trim()).slice(-15)
      .map(line => line.trim().replace(/^[│\s]+|[│\s]+$/g, ''));
    for (let i = 0; i < lines.length; i++) {
      const title = lines[i].replace(/^[▶❯]\s*/, '');
      const plan = title.startsWith('Ready to build with this plan?');
      if (!plan && !/^(?:Run this command\?|Write this file\?|Apply these edits\?|Stop this task\?)/.test(title) && !/^Approve [^\n?]+\?$/.test(title)) continue;
      const choice = plan ? /^Approve/ : /^Approve once/;
      if (lines.slice(i + 1).some(line => choice.test(line.replace(/^(?:[▶❯]\s*)?(?:\d+\.\s*)?/, '')))) return true;
    }
    return false;
  },
  async findTranscript(session, dir) { return findTranscript(session, dir); },
  async findArchiveTranscript(session, dir) { return findTranscript(session, dir, { strict: true }); },
  leadInputComposer(session, pane) {
    return inspectKimiComposer(pane);
  },
  observeTerminalState(session, pane) {
    const emptyPrompt = (scope = null) => ({
      recognized: false,
      scope,
      request_id: null,
      action: null,
      allowed_actions: [],
      action_keys: {},
      action_visible: false,
      authorized_keys: { confirm: [], cancel: [], amend: [] },
    });
    const isWorking = /^\s*[•●⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s*(?:Working|Thinking|Running)\b/im.test(String(pane || ''));
    if (typeof pane !== 'string' || !pane.trim()) {
      return { focus: 'unknown', prompt: emptyPrompt(), composer: { found: false, focused: false, empty: false } };
    }
    if (trustTitle.test(pane)) {
      return { focus: 'modal', prompt: emptyPrompt(), composer: { found: false, focused: false, empty: false } };
    }
    if (!/│\s*>/.test(pane)) {
      const rawLines = pane.split(/\r?\n/);
      const nonEmpty = [];
      for (let idx = 0; idx < rawLines.length; idx++) {
        if (rawLines[idx].trim()) nonEmpty.push({ index: idx, line: rawLines[idx].trim().replace(/^[│\s]+|[│\s]+$/g, '') });
      }
      const lines = nonEmpty.slice(-15);
      for (let i = 0; i < lines.length; i++) {
        const title = lines[i].line.replace(/^[▶❯›]\s*/, '');
        const plan = title.startsWith('Ready to build with this plan?');
        const perm = /^(?:Run this command\?|Write this file\?|Apply these edits\?|Stop this task\?)/.test(title) || /^Approve [^\n?]+\?$/.test(title);
        if (!plan && !perm) continue;
        const scope = plan ? 'plan' : 'permission';
        const block = lines.slice(i);
        const options = [];
        const selected = [];
        for (const entry of block.slice(1)) {
          const rawLine = entry.line;
          const selMatch = /^[▶❯›]\s*(.+)$/.exec(rawLine);
          const clean = (selMatch ? selMatch[1] : rawLine).replace(/^\d+\.\s*/, '').trim();
          let action = null;
          if (/^Approve once\b/i.test(clean)) action = 'approve_once';
          else if (/^Approve for this session\b/i.test(clean)) action = 'approve_session';
          else if (plan && /^Approve\b/i.test(clean)) action = 'approve';
          else if (/^Reject\b/i.test(clean)) action = 'reject';
          else if (plan && /^Revise plan\b/i.test(clean)) action = 'revise';
          if (action) options.push(action);
          if (selMatch) selected.push({ index: entry.index, line: rawLine, action });
        }
        if (selected.length !== 1 || !selected[0].action) {
          return {
            focus: 'prompt',
            prompt: emptyPrompt(scope),
            composer: { found: false, focused: false, empty: false },
            ...(isWorking ? { run: { active: true } } : {}),
          };
        }
        const allowed_actions = [...new Set(options)];
        const selectedAction = selected[0].action;
        const cancelKeys = allowed_actions.includes('reject') ? ['Escape'] : [];
        const action_keys = { [selectedAction]: ['Enter', 'C-m'] };
        if (cancelKeys.length) {
          action_keys.reject = selectedAction === 'reject' ? ['Enter', 'C-m', 'Escape'] : ['Escape'];
        }
        return {
          focus: 'prompt',
          prompt: {
            recognized: true,
            scope,
            request_id: null,
            action: selectedAction,
            allowed_actions,
            action_keys,
            action_visible: true,
            action_line: selected[0].index,
            content_text: block.map(entry => entry.line).join('\n'),
            authorized_keys: { confirm: ['Enter', 'C-m'], cancel: cancelKeys, amend: [] },
          },
          composer: { found: false, focused: false, empty: false },
          ...(isWorking ? { run: { active: true } } : {}),
        };
      }
    }
    const comp = inspectKimiComposer(pane);
    if (comp.focused) {
      return {
        focus: 'composer',
        prompt: emptyPrompt(),
        composer: {
          found: true,
          focused: true,
          empty: comp.empty,
          ...(comp.draft !== undefined ? { draft_text: comp.draft } : {}),
          ...(comp.truncated ? { truncated: true } : {}),
          ...(comp.wrappedPaste !== undefined ? { wrapped_paste_text: comp.wrappedPaste } : {}),
          ...(comp.pasteIndicator ? { paste_indicator: true, paste_text: comp.paste_text } : {}),
          idle_footer: !isWorking && /^\s*context:\s*\d+%/im.test(pane),
        },
        run: { active: isWorking },
      };
    }
    return {
      focus: 'unknown',
      prompt: emptyPrompt(),
      composer: { found: false, focused: false, empty: false },
      ...(isWorking ? { run: { active: true } } : {}),
    };
  },
  async leadInputBoundary(session, pane, options = {}) {
    const file = session?.source_transcript || await findTranscript(session, session?.account_dir);
    if (!file || !session?.kimi_log_id) return options.kind === 'initialize' && session?.idle_start && !file ? (options.unbound_boundary || { unbound: true, was_unbound: true, pane_generation: session.pane_generation ?? null, created_at: new Date().toISOString() }) : null;
    const pos = lastCompleteRowOffset(file);
    if (!pos || pos.dev !== session.kimi_log_id.dev || pos.ino !== session.kimi_log_id.ino) return null;
    return {
      file,
      dev: pos.dev,
      ino: pos.ino,
      boundary_offset: pos.boundary_offset,
      kimi_session_id: session.kimi_session_id || null,
      last_turn_id: Number.isInteger(session.kimi_last_turn) ? session.kimi_last_turn : null,
      pane_generation: session.pane_generation ?? null,
      created_at: new Date().toISOString(),
    };
  },
  async leadInputEvidence(session, receipt, pane) {
    if (!receipt || typeof receipt.text !== 'string' || !normalizeKimiText(receipt.text)) {
      return { disposition: 'pending' };
    }
    const boundary = receipt.boundary;
    if (boundary?.unbound && session?.source_transcript && session.kimi_log_id && boundary.pane_generation === (session.pane_generation ?? null)) {
      Object.assign(boundary, { unbound: false, file: session.source_transcript, ...session.kimi_log_id, boundary_offset: 0, kimi_session_id: session.kimi_session_id || null });
    }
    const file = boundary?.file || null;
    if (!file || !Number.isInteger(boundary?.dev) || !Number.isInteger(boundary?.ino) || !Number.isInteger(boundary?.boundary_offset)) {
      return { disposition: 'pending' };
    }
    const scanned = await scanKimiWire(file, boundary);
    if (!scanned || !scanned.compatible) return { disposition: 'pending' };
    const needle = normalizeKimiText(receipt.text);
    let promptOrdinal = 0;
    const matches = [];
    const endedTurns = new Map();
    for (const rec of scanned.records) {
      const row = rec.row;
      if (row?.type === 'turn.prompt' && row.origin?.kind === 'user' && (row.agentId === undefined || row.agentId === 'main')) {
        const turnId = Number.isInteger(row.turnId) ? row.turnId : promptOrdinal;
        promptOrdinal += 1;
        if (rec.start >= boundary.boundary_offset && normalizeKimiText(userPromptText(row.input)) === needle) {
          matches.push({ turnId, offset: rec.start });
        }
      } else if (row?.type === 'turn.ended' && (row.agentId === undefined || row.agentId === 'main') && Number.isInteger(row.turnId)) {
        endedTurns.set(String(row.turnId), row);
      }
    }
    const uniqueTurns = [...new Set(matches.map(m => String(m.turnId)))];
    if (uniqueTurns.length !== 1) return { disposition: 'pending' };
    const matched = matches[0];
    const endRow = endedTurns.get(String(matched.turnId));
    const mapped = endRow ? mapKimiTurnEnd(endRow, file) : null;
    return {
      disposition: 'accepted',
      turn_id: String(matched.turnId),
      turn_state: endRow ? 'ended' : 'active',
      transcript_record: { file, dev: scanned.stat.dev, ino: scanned.stat.ino, offset: matched.offset, turn_id: matched.turnId },
      ...(endRow ? { reason: endRow.reason } : {}),
      ...(mapped?.interrupted ? { interrupted: true } : {}),
      ...(mapped?.type === 'limit-hit' ? { limit_hit: true, error: mapped.error } : {}),
      ...(mapped?.type === 'turn-failed' ? { failed: true, error: mapped.error } : {}),
    };
  },
  async leadInputTurn(session, pane, state) {
    const targetTurnId = state?.turn_id !== undefined && state?.turn_id !== null ? String(state.turn_id) : null;
    const boundary = state?.boundary || null;
    const file = boundary?.file || state?.file || session?.source_transcript || null;
    const expected = boundary ? { dev: boundary.dev, ino: boundary.ino } : session?.kimi_log_id;
    if (!file || !expected) return { turn_id: targetTurnId, turn_state: 'unknown' };
    const scanned = await scanKimiWire(file, expected);
    if (!scanned || !scanned.compatible) return { turn_id: targetTurnId, turn_state: 'unknown' };
    let promptOrdinal = 0;
    const seenPrompts = new Set();
    let activeTurnId = null;
    let lastEndedTurnId = null;
    const endedTurns = new Map();
    for (const rec of scanned.records) {
      const row = rec.row;
      if (row?.type === 'turn.prompt' && row.origin?.kind === 'user' && (row.agentId === undefined || row.agentId === 'main')) {
        const turnId = String(Number.isInteger(row.turnId) ? row.turnId : promptOrdinal);
        promptOrdinal += 1;
        seenPrompts.add(turnId);
        activeTurnId = turnId;
      } else if (row?.type === 'turn.ended' && (row.agentId === undefined || row.agentId === 'main') && Number.isInteger(row.turnId)) {
        const turnId = String(row.turnId);
        endedTurns.set(turnId, row);
        lastEndedTurnId = turnId;
        if (activeTurnId === turnId) activeTurnId = null;
      }
    }
    const formatEnded = (tid, endRow) => {
      const mapped = mapKimiTurnEnd(endRow, file);
      return {
        turn_id: tid,
        turn_state: 'ended',
        reason: endRow.reason,
        ...(mapped.interrupted ? { interrupted: true } : {}),
        ...(mapped.type === 'limit-hit' ? { limit_hit: true, error: mapped.error } : {}),
        ...(mapped.type === 'turn-failed' ? { failed: true, error: mapped.error } : {}),
      };
    };
    if (targetTurnId !== null) {
      if (endedTurns.has(targetTurnId)) return formatEnded(targetTurnId, endedTurns.get(targetTurnId));
      if (seenPrompts.has(targetTurnId) || activeTurnId === targetTurnId) return { turn_id: targetTurnId, turn_state: 'active' };
      return { turn_id: targetTurnId, turn_state: 'unknown' };
    }
    if (activeTurnId !== null) return { turn_id: activeTurnId, turn_state: 'active' };
    if (lastEndedTurnId !== null) return formatEnded(lastEndedTurnId, endedTurns.get(lastEndedTurnId));
    return { turn_id: null, turn_state: 'unknown' };
  },
  async leadInputCompletion(session, event, state, pane) {
    const rawTurnId = event?.turn_id ?? event?.turnId ?? state?.turn_id ?? null;
    const eventTurnId = rawTurnId !== null && rawTurnId !== undefined ? String(rawTurnId) : null;
    const boundary = state?.boundary || null;
    const file = event?.transcript_path || boundary?.file || state?.file || session?.source_transcript || null;
    const expected = boundary ? { dev: boundary.dev, ino: boundary.ino } : session?.kimi_log_id;
    if (!file || !expected || eventTurnId === null) {
      return { turn_id: eventTurnId, disposition: 'pending', reason: 'missing_evidence' };
    }
    const scanned = await scanKimiWire(file, expected);
    if (!scanned || !scanned.compatible) {
      return { turn_id: eventTurnId, disposition: 'pending', reason: 'file_mismatch' };
    }
    let promptOrdinal = 0;
    const seenPrompts = new Set();
    const endedTurns = new Map();
    for (const rec of scanned.records) {
      const row = rec.row;
      if (row?.type === 'turn.prompt' && row.origin?.kind === 'user' && (row.agentId === undefined || row.agentId === 'main')) {
        const turnId = String(Number.isInteger(row.turnId) ? row.turnId : promptOrdinal);
        promptOrdinal += 1;
        seenPrompts.add(turnId);
      } else if (row?.type === 'turn.ended' && (row.agentId === undefined || row.agentId === 'main') && Number.isInteger(row.turnId)) {
        endedTurns.set(String(row.turnId), row);
      }
    }
    const endRow = endedTurns.get(eventTurnId);
    if (endRow) {
      const mapped = mapKimiTurnEnd(endRow, file);
      return {
        turn_id: eventTurnId,
        disposition: 'terminal',
        reason: endRow.reason,
        ...(mapped.interrupted ? { interrupted: true } : {}),
        ...(mapped.type === 'limit-hit' ? { limit_hit: true, error: mapped.error } : {}),
        ...(mapped.type === 'turn-failed' ? { failed: true, error: mapped.error } : {}),
      };
    }
    if (seenPrompts.has(eventTurnId)) {
      if (event?.implicit === true && String(state?.stable_idle_turn_id) === eventTurnId && Object.values(state?.receipts || {}).some(r => r?.disposition === 'accepted' && String(r.turn_id) === eventTurnId && !r.completion && !r.no_completion_due)) return { turn_id: eventTurnId, disposition: 'terminal' };
      return { turn_id: eventTurnId, disposition: 'pending', reason: 'turn_active' };
    }
    return { turn_id: eventTurnId, disposition: 'pending', reason: 'unconfirmed' };
  },
};

Object.assign(module.exports, require('../message-start-evidence').createWatch(module.exports, (row, text) => row?.type === 'turn.prompt' && row.origin?.kind === 'user' && (row.agentId === undefined || row.agentId === 'main') && normalizeKimiText(userPromptText(row.input)) === normalizeKimiText(text), undefined, rows => rows.some(r => r.row?.type === 'metadata' && compatibleWire(r.row))));
