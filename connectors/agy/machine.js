'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');
const { execFile } = require('node:child_process');
const c = require('../common');
const { run } = require('../../machine/lib/usage-probe');
const { DUPLICATE_HEADERS, serverLabel } = require('../../machine/lib/project-mcp');
const onboarding = ['Choose your color scheme', 'Terms of Service & Data Use', 'Do you trust the contents of this project?', 'Requesting permission for:'];
const syntheticEndedSize = new Map();
function statSize(file) { try { return fs.statSync(file).size; } catch { return null; } }
function extractInputBox(pane) {
  const lines = pane.split('\n');
  const borders = [];
  for (let i = lines.length - 1; i >= 0 && borders.length < 2; i--) if (/^─{20,}\s*$/.test(lines[i].trimEnd())) borders.push(i);
  if (borders.length < 2) return null;
  const [bottomIdx, topIdx] = borders;
  const box = lines.slice(topIdx + 1, bottomIdx).join('\n').replace(/^> ?/, '').trim();
  return { box, topIdx, bottomIdx, footer: lines.slice(bottomIdx + 1).join('\n') };
}
function footerText(pane, extracted) { return extracted ? extracted.footer : pane.split('\n').filter(line => line.trim()).slice(-3).join('\n'); }
function isWorkingPane(pane, extracted) { return footerText(pane, extracted).includes('esc to cancel') || module.exports.promptText(pane); }
function isIdleFooter(pane, extracted) { return footerText(pane, extracted).includes('? for shortcuts') && !isWorkingPane(pane, extracted) && !onboarding.some(s => pane.includes(s)); }
function isEmptyOrPlaceholder(box) { return box === '' || /^Auto mode:/i.test(box); }
function parseUsage(raw) {
  if (typeof raw === 'string') raw = JSON.parse(raw);
  if (raw?.status !== 'SUCCESS' || raw?.command?.name !== 'usage' || !Array.isArray(raw.command?.data?.groups)) throw new Error('invalid Antigravity usage response');
  const group = raw.command.data.groups.find(g => g?.name === 'Gemini Models');
  const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
  const window = pred => {
    const b = buckets.find(pred);
    if (!b || typeof b.remaining_fraction !== 'number' || !Number.isFinite(b.remaining_fraction)) return null;
    const used = Math.min(Math.max((1 - b.remaining_fraction) * 100, 0), 100);
    const reset = typeof b.reset_time === 'string' && b.reset_time.trim() ? Date.parse(b.reset_time) : NaN;
    return { used, resets_at: Number.isFinite(reset) && reset > 0 ? new Date(reset).toISOString() : null };
  };
  const five_hour = window(b => b?.window === '5h' || b?.id === 'gemini-5h');
  const week = window(b => b?.window === 'weekly' || b?.id === 'gemini-weekly');
  if (!five_hour && !week) throw new Error('no usage windows');
  return { five_hour, week, ...([five_hour, week].some(w => w && w.used >= 100) ? { reached: true } : {}) };
}
function resolveAgyLaunch(model, effort) {
  const fallback = { agyLaunchModel: model, agyLaunchEffort: effort };
  const script = process.env.WHEELCHAIR_AGY_MODEL_SCRIPT || path.join(c.root, 'codex', 'model.sh');
  const timeout = Number(process.env.WHEELCHAIR_AGY_LAUNCH_TIMEOUT_MS) || 15000;
  return new Promise(resolve => {
    execFile(script, ['agy-launch', model, ...(effort ? [effort] : [])], { timeout }, (error, stdout) => {
      const match = !error && /^([^\t\r\n]+)\t([^\t\r\n]*)\n$/.exec(stdout);
      resolve(match ? { agyLaunchModel: match[1], agyLaunchEffort: match[2] } : fallback);
    });
  });
}
function parseAgyJson(out) {
  try { return JSON.parse(out.trim()); } catch {}
  for (const line of out.split('\n').reverse()) {
    try { const value = JSON.parse(line); if (value && typeof value === 'object' && !Array.isArray(value)) return value; } catch {}
  }
  return null;
}
// The text one USER_INPUT row recorded. The closing tag is the last one, so input that
// itself contains the tag is never cut short into a match for something shorter.
function userInputText(content) {
  if (typeof content !== 'string') return null;
  if (!content.startsWith('<USER_REQUEST>')) return content;
  const end = content.lastIndexOf('</USER_REQUEST>');
  return end < 0 ? null : content.slice('<USER_REQUEST>'.length, end);
}
// A bracketed paste can deliver line breaks as carriage returns.
function normalizeInput(text) { return text.replace(/\r\n?/g, '\n').trim(); }
function compactRows(session, baseline) {
  let fd;
  try {
    if (!session.source_transcript || !Number.isInteger(baseline.transcriptSize) || baseline.transcriptSize < 0) return { readable: false, rows: [] };
    const size = fs.statSync(session.source_transcript).size;
    if (size < baseline.transcriptSize) return { readable: false, truncated: true, rows: [] };
    fd = fs.openSync(session.source_transcript, 'r');
    const buffer = Buffer.alloc(size - baseline.transcriptSize);
    let read = 0;
    while (read < buffer.length) { const n = fs.readSync(fd, buffer, read, buffer.length - read, baseline.transcriptSize + read); if (!n) throw new Error('short transcript read'); read += n; }
    const lines = buffer.toString('utf8').split('\n'); lines.pop();
    const rows = [];
    for (const line of lines) { try { rows.push(JSON.parse(line)); } catch {} }
    return { readable: true, rows };
  } catch { return { readable: false, rows: [] }; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
module.exports = {
  recognizePane: text => text.includes('Antigravity CLI'),

  stepVocabulary: c.stepVocabularies.codexStyle,
  loginEnv: () => ({}), sessionNameEnv: true, parseUsage,
  usageProbe(dir, options = {}) { return run('agy', ['-p', '/usage', '--output-format', 'json'], { ...options, env: { ...process.env }, parse: parseUsage }); },
  prepare() {
    const file = path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
    const wanted = { Stop: [{ type: 'command', command: `${c.quote(path.join(c.root, 'machine', 'hook.sh'))} agy` }] };
    let data = {}, mode = 0o644;
    try {
      const text = fs.readFileSync(file, 'utf8');
      mode = fs.statSync(file).mode & 0o7777;
      data = JSON.parse(text);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error("Couldn't update Antigravity's hooks file");
    }
    if (JSON.stringify(data.wheelchair) === JSON.stringify(wanted)) return;
    data.wheelchair = wanted;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode });
    fs.chmodSync(temp, mode);
    fs.renameSync(temp, file);
  },
  async launchContext(service, input, session) {
    if (!input.model) return {};
    return resolveAgyLaunch(input.model, session.effort);
  },
  asideModel: /^[a-z0-9][a-z0-9._-]{0,63}$/,
  async asidePrepare(runChild, onSpawn, input) { return { servers: [], ...await resolveAgyLaunch(input.model, input.effort) }; },
  asideArgv(input, context) {
    const model = context.prepared?.agyLaunchModel ?? input.model;
    const effort = context.prepared?.agyLaunchEffort ?? input.effort;
    const text = input.mode === 'fork' ? `${context.prompt}\n\n${context.message}` : context.message;
    return ['agy', `-p=${text}`, '--output-format', 'json', '--disable-slash-commands', '--settings', JSON.stringify({ trustedWorkspaces: [input.cwd] }), '--dangerously-skip-permissions', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []), ...(input.mode === 'resume' ? ['--conversation', input.from] : [])];
  },
  asideMessage() { return ''; },
  asideResult(input, result) {
    const parsed = parseAgyJson(result.out);
    const limit = /quota|rate.?limit|resource.?exhausted|429/i.test([parsed?.error, result.err, result.out].filter(Boolean).join('\n'));
    const convId = typeof parsed?.conversation_id === 'string' && parsed.conversation_id.trim() ? parsed.conversation_id.trim() : null;
    const reply = typeof parsed?.response === 'string' ? parsed.response.trim() : '';
    if (result.code === 0 && parsed?.status === 'SUCCESS' && reply && (input.mode === 'resume' || convId)) return { state: 'ok', reply, conversation_id: convId || input.from, limit: false };
    if (parsed?.status === 'SUCCESS' && !reply && Array.isArray(parsed.denied_actions) && parsed.denied_actions.length) return { state: 'failed', error: 'Antigravity blocked a tool action in headless mode', limit: false };
    const error = (typeof parsed?.error === 'string' && parsed.error.trim()) || result.err.split('\n').map(line => line.trim()).filter(Boolean).pop() || (result.code !== 0 ? 'Antigravity failed' : 'Antigravity ended without a reply');
    return { state: 'failed', error, limit };
  },
  command(input, session, worktree, context) {
    const model = context.agyLaunchModel ?? input.model;
    const effort = context.agyLaunchEffort ?? session.effort;
    const settingsPath = path.join(context.stateDir, 'settings', `${session.name}.json`);
    const servers = {}, warnings = [];
    const extras = context.tools ? context.extraServers || [] : [];
    if (context.tools && (context.mcp || extras.length)) {
      for (const [name, original] of [...Object.entries(context.mcp?.servers || {}), ...extras.map(({ name, entry }) => [name, entry])]) {
        const entry = Object.hasOwn(context.replaceEntries || {}, name) ? context.replaceEntries[name] : original;
        if (entry === null) continue;
        let reason, translated;
        if (!/^[A-Za-z0-9_-]+$/.test(name)) reason = 'its name must use only letters, digits, _ and -';
        else if (entry.type === 'sse') reason = 'uses sse, which Antigravity does not support here';
        else if (entry.type === 'http') {
          const headers = entry.headers || {}, names = Object.keys(headers);
          if (entry[DUPLICATE_HEADERS] || new Set(names.map(key => key.toLowerCase())).size !== names.length) reason = 'has the same header twice';
          else if ([entry.url, ...names, ...Object.values(headers)].some(value => value.includes('${'))) reason = 'uses ${...} that Antigravity cannot pass through';
          else translated = { type: 'http', url: entry.url, headers };
        } else {
          const env = {}, fields = [entry.command, ...(entry.args || [])];
          for (const [key, value] of Object.entries(entry.env || {})) {
            if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && value === '${' + key + '}') continue;
            fields.push(key, value);
            Object.defineProperty(env, key, { value, enumerable: true, writable: true, configurable: true });
          }
          if (fields.some(value => value.includes('${'))) reason = 'uses ${...} that Antigravity cannot pass through';
          else translated = session.primary_worktree ? { command: 'sh', args: ['-c', 'cd "$1" && shift && exec "$@"', 'wheelchair-mcp', session.primary_worktree, entry.command.includes('/') && !path.isAbsolute(entry.command) ? path.resolve(session.primary_worktree, entry.command) : entry.command, ...(entry.args || [])], env } : { command: entry.command, args: entry.args || [], env };
        }
        if (!reason && name === 'wheelchair-tools' && extras.some(extra => extra.name === name && extra.folder === 'bridge')) translated.timeoutSeconds = 260;
        if (reason) warnings.push({ names: [name], text: `${serverLabel(name)}: skipped on Antigravity: ${reason}` });
        else Object.defineProperty(servers, name, { value: translated, enumerable: true, writable: true, configurable: true });
      }
    }
    let toolFiles;
    if (Object.keys(servers).length) {
      const dir = path.join(context.stateDir, 'agy-tools', encodeURIComponent(session.name));
      const plugin = path.join(dir, '.agents', 'plugins', 'wheelchair-project');
      toolFiles = { dir, files: [
        { path: path.join(plugin, 'plugin.json'), text: JSON.stringify({ name: 'wheelchair-project', version: '1' }, null, 2) + '\n' },
        { path: path.join(plugin, 'mcp_config.json'), text: JSON.stringify({ mcpServers: servers }, null, 2) + '\n' },
      ] };
    }
    return { loaded: [...c.loadedTools(Object.keys(servers).filter(name => !extras.some(extra => extra.name === name)), context.mcp, context.mount, context.replaceEntries), ...extras.filter(extra => Object.hasOwn(servers, extra.name)).map(extra => ({ name: extra.name, windows: !!extra.windows, wrapped: !!extra.wrapped, unity: !!extra.unity }))], ...(warnings.length ? { warnings } : {}), ...(toolFiles ? { toolFiles } : {}), settingsPath, settings: { trustedWorkspaces: [worktree], queuedMessages: 'send-immediately' }, argv: ['agy', '--settings', settingsPath, ...(toolFiles ? ['--add-dir', toolFiles.dir] : []), '--dangerously-skip-permissions', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])] };
  },
  firstMessage(input, promptPath) { const first = input.brief || input.first_message || ''; return `[wc:role] Role: ${input.role}\nRead ${promptPath} before responding: it holds your role rules and card rules. Read it again only if it is no longer in your context.\n\n${first}`; },
  readyText(session, pane) { return pane.includes('? for shortcuts') && !onboarding.some(s => pane.includes(s)); },
  answerPrompts() { return null; },
  promptText(pane) { return pane.includes('Requesting permission for:') && pane.includes('Run this command?'); },
  findTranscript(session) { return session.source_transcript || null; },
  hookEvent(raw) {
    if (raw.hookEventName !== 'Stop') return null;
    const error = typeof raw.error === 'string' ? raw.error : '';
    if (raw.terminationReason === 'error' || error) return { type: /quota|rate.?limit|resource.?exhausted|429/i.test(error) ? 'limit-hit' : 'turn-failed', error: error || 'unknown' };
    return { type: 'turn-ended', conversation_id: raw.conversationId, agy_transcript: raw.transcriptPath, last_user_input: raw.lastUserInput, payload: raw };
  },
  submitBaseline(session, pane, options = {}) {
    syntheticEndedSize.delete(session.name);
    const bound = Boolean(session.source_transcript), transcriptSize = bound ? statSize(session.source_transcript) : null;
    const extracted = extractInputBox(pane), wasBusy = isWorkingPane(pane, extracted), wasIdle = isIdleFooter(pane, extracted);
    const inputBox = extracted ? extracted.box : null, hasPendingText = (!wasBusy || options?.midTurn === true) && extracted !== null && !isEmptyOrPlaceholder(extracted.box);
    return { bound, transcriptSize, wasBusy, wasIdle, inputBox, hasPendingText };
  },
  submitCheck(session, pane, baseline, text, options = {}) {
    let transcriptReadable = true;
    if (baseline.bound) {
      if (baseline.transcriptSize === null) transcriptReadable = false;
      else {
        let fd;
        try {
          const size = fs.statSync(session.source_transcript).size;
          if (size < baseline.transcriptSize) transcriptReadable = false;
          else if (size > baseline.transcriptSize) {
            fd = fs.openSync(session.source_transcript, 'r');
            const buffer = Buffer.alloc(size - baseline.transcriptSize);
            let read = 0;
            while (read < buffer.length) { const n = fs.readSync(fd, buffer, read, buffer.length - read, baseline.transcriptSize + read); if (!n) throw new Error('short transcript read'); read += n; }
            const lines = buffer.toString('utf8').split('\n'); lines.pop();
            for (const line of lines) { try { if (JSON.parse(line)?.type === 'USER_INPUT') return 'accepted'; } catch {} }
          }
        } catch { transcriptReadable = false; } finally { if (fd !== undefined) fs.closeSync(fd); }
      }
    }
    if (!baseline.bound && session.source_transcript && !options?.midTurn) return 'accepted';
    if (baseline.wasBusy) {
      if (!options?.midTurn) return 'accepted';
      const extracted = extractInputBox(pane);
      if (extracted !== null && !isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)) return 'pending-enter';
      if (extracted !== null && isIdleFooter(pane, extracted) && isEmptyOrPlaceholder(extracted.box) && (!baseline.bound || transcriptReadable)) return 'dropped';
      return 'accepted';
    }
    const extracted = extractInputBox(pane);
    if (isWorkingPane(pane, extracted)) return 'accepted';
    if (!baseline.bound && typeof text === 'string' && text.startsWith('[wc:role]') && extracted !== null && pane.split('\n').slice(0, extracted.topIdx).some(line => line.includes('> [wc:role]'))) return 'accepted';
    if (extracted === null) return 'inconclusive';
    if (!isEmptyOrPlaceholder(extracted.box) && (baseline.hasPendingText || extracted.box !== baseline.inputBox)) return 'pending-enter';
    if (isIdleFooter(pane, extracted) && isEmptyOrPlaceholder(extracted.box) && (!baseline.bound || transcriptReadable)) return 'dropped';
    return 'inconclusive';
  },
  submitEvidence(session, baseline, text) {
    const wanted = typeof text === 'string' ? normalizeInput(text) : '';
    if (!baseline.bound || !wanted) return false;
    return compactRows(session, baseline).rows.some(row => {
      const recorded = row?.type === 'USER_INPUT' ? userInputText(row.content) : null;
      return recorded !== null && normalizeInput(recorded) === wanted;
    });
  },
  contextTokens(session) {
    if (!session.source_transcript) return null;
    let fd, total = null;
    try {
      const size = fs.statSync(session.source_transcript).size;
      fd = fs.openSync(session.source_transcript, 'r');
      const buffer = Buffer.alloc(64 * 1024), decoder = new StringDecoder('utf8');
      let offset = 0, leftover = '';
      while (offset < size) {
        const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
        if (!n) throw new Error('short transcript read');
        offset += n;
        const lines = (leftover + decoder.write(buffer.subarray(0, n))).split('\n'); leftover = lines.pop();
        for (const line of lines) {
          try {
            const row = JSON.parse(line);
            if (row?.type === 'CHECKPOINT') total = null;
            else if (row?.type === 'PLANNER_RESPONSE') total = (Number(row.input_tokens) || 0) + (Number(row.cache_read_tokens) || 0);
          } catch {}
        }
      }
      return Number.isInteger(total) && total > 0 ? total : null;
    } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
  },
  compactCommand() { return '/compact'; },
  compactReady(session, pane) {
    const extracted = extractInputBox(pane);
    return Boolean(session.source_transcript) && statSize(session.source_transcript) !== null && extracted !== null && isIdleFooter(pane, extracted) && !isWorkingPane(pane, extracted) && isEmptyOrPlaceholder(extracted.box);
  },
  compactAccepted(session, pane, baseline) {
    const appended = compactRows(session, baseline);
    if (appended.rows.some(row => row?.type === 'USER_INPUT' || row?.type === 'CHECKPOINT')) return 'accepted';
    const extracted = extractInputBox(pane);
    if (isWorkingPane(pane, extracted)) return 'accepted';
    if (extracted === null) return 'inconclusive';
    if (!isEmptyOrPlaceholder(extracted.box)) return 'pending-enter';
    if (isIdleFooter(pane, extracted) && appended.readable) return 'dropped';
    return 'inconclusive';
  },
  compactState(session, pane, baseline) {
    if (onboarding.some(s => pane.includes(s)) || module.exports.promptText(pane)) return 'failed';
    const appended = compactRows(session, baseline);
    if (appended.truncated) return 'failed';
    if (!appended.readable) return 'running';
    const extracted = extractInputBox(pane);
    return appended.rows.some(row => row?.type === 'CHECKPOINT' && row.status === 'DONE') && extracted !== null && isIdleFooter(pane, extracted) && !isWorkingPane(pane, extracted) && isEmptyOrPlaceholder(extracted.box) ? 'done' : 'running';
  },
  idleTurnState(session, pane) {
    if (!session.agy_conversation_id || !session.source_transcript) return { state: 'unknown' };
    const extracted = extractInputBox(pane);
    if (isWorkingPane(pane, extracted) || !isIdleFooter(pane, extracted)) return { state: 'busy' };
    if (extracted === null || !isEmptyOrPlaceholder(extracted.box)) return { state: 'unknown' };
    const watermark = Number.isInteger(session.turn_transcript_offset) && session.turn_transcript_offset >= 0 ? session.turn_transcript_offset : 0;
    let fd, sawUserInput = false, lastType = null;
    try {
      const size = fs.statSync(session.source_transcript).size;
      if (size <= watermark) return { state: 'busy' };
      fd = fs.openSync(session.source_transcript, 'r');
      const buffer = Buffer.alloc(64 * 1024), decoder = new StringDecoder('utf8');
      let offset = watermark, leftover = '';
      while (offset < size) {
        const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
        if (!n) throw new Error('short transcript read');
        offset += n; const lines = (leftover + decoder.write(buffer.subarray(0, n))).split('\n'); leftover = lines.pop();
        for (const line of lines) { try { const row = JSON.parse(line); if (row?.type === 'USER_INPUT' || row?.type === 'PLANNER_RESPONSE') { if (row.type === 'USER_INPUT') sawUserInput = true; lastType = row.type; } } catch {} }
      }
    } catch { return { state: 'unknown' }; } finally { if (fd !== undefined) fs.closeSync(fd); }
    if (sawUserInput && lastType === 'PLANNER_RESPONSE') return { state: 'idle-finished', event: { type: 'turn-ended', conversation_id: session.agy_conversation_id, agy_transcript: session.source_transcript, synthetic: true } };
    return { state: 'busy' };
  },
  onTurnEnded(session, event) {
    if (!session.agy_conversation_id) {
      if (!event.conversation_id || !event.agy_transcript) return { ignored: true };
      let role = event.last_user_input?.startsWith('[wc:role]');
      if (!role) {
        try {
          const row = fs.readFileSync(event.agy_transcript, 'utf8').split('\n').map(line => { try { return JSON.parse(line); } catch { return null; } }).find(item => item?.type === 'USER_INPUT');
          role = typeof row?.content === 'string' && (row.content.startsWith('[wc:role]') || row.content.startsWith('<USER_REQUEST>\n[wc:role]'));
        } catch {}
      }
      if (!role) return { ignored: true };
      session.agy_conversation_id = event.conversation_id; session.source_transcript = event.agy_transcript;
    }
    if (session.agy_conversation_id !== event.conversation_id) return { ignored: true };
    if (event.synthetic) syntheticEndedSize.set(session.name, statSize(session.source_transcript));
    else if (syntheticEndedSize.has(session.name)) {
      const expected = syntheticEndedSize.get(session.name), current = statSize(session.source_transcript);
      syntheticEndedSize.delete(session.name);
      if (session.turn_active === false && expected != null && current === expected) return { ignored: true };
    }
    const context_tokens = module.exports.contextTokens(session);
    return { ...(context_tokens != null ? { context_tokens } : {}) };
  },
  loginCommand() { return ['agy']; },
  loginCwd(stateDir) { const dir = path.join(stateDir, 'agy-login'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir; },
  loginPrompt(pane) {
    if (pane.includes('Select login method') && pane.includes('> 1. Google OAuth')) return { step: 'method', keys: ['Enter'] };
    if (pane.includes('Choose your color scheme')) return { step: 'theme', keys: ['Enter'] };
    if (pane.includes('Terms of Service & Data Use')) return { step: 'data', keys: ['Enter', 'Down', 'Right', 'Enter'] };
    if (pane.includes('Do you trust the contents of this project?')) return { step: 'trust', keys: ['Enter'] };
    return null;
  },
  parseLogin(pane) {
    const lines = pane.replace(/\r/g, '').split('\n');
    let url = null;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/https:\/\/accounts\.google\.com\/[^\s]*/);
      if (!m) continue;
      url = m[0];
      if (m.index + m[0].length === lines[i].trimEnd().length) {
        for (let j = i + 1; j < lines.length; j++) {
          const part = lines[j].trim();
          if (!part || !/^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(part)) break;
          url += part;
        }
      }
      if (url === 'https://accounts.google.com/') { url = null; continue; }
      break;
    }
    return url ? { url, code: null, wantsCode: /paste the authorization code/i.test(pane) } : null;
  },
  loginDone(pane) { return pane.includes('? for shortcuts') && !pane.includes('Welcome to Antigravity CLI!') && !onboarding.some(s => pane.includes(s)); },
  versionObservation(r) {
    const match = (r?.stdout || '').trim().match(/^(?:Antigravity )?(.*)$/);
    return match && c.strictSemver(match[1]) ? 'ready' : null;
  },
  loginStatus() {
    return c.status('agy', ['models'], {}, (out, r) => {
      const stdout = out || '', stderr = r.stderr || '';
      const logged_in = r.status === 0 && !/Please sign in/i.test(stdout);
      if (r.status === 1) {
        const lines = `${stdout}\n${stderr}`.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (lines.includes('Error: Please sign in to view available models. Launch the CLI without arguments to sign in.')) {
          return { logged_in: false, login_observation: 'signed_out' };
        }
        return { logged_in: false };
      }
      if (logged_in && !/Please sign in/i.test(stderr)) {
        const modelLine = stdout.split(/\r?\n/).some(line => /^[a-z0-9][a-z0-9._-]*\t\S/.test(line.trim()));
        if (modelLine) return { logged_in: true, login_observation: 'signed_in' };
      }
      return { logged_in };
    });
  },
  seed() {},
};
