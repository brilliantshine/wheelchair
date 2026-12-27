'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const c = require('../common');
const usual = () => c.home('CODEX_HOME', '.codex');
const loginEnv = dir => dir ? { CODEX_HOME: dir } : {};
const { run } = require('../../machine/lib/usage-probe');
const { DUPLICATE_HEADERS, serverLabel } = require('../../machine/lib/project-mcp');
const { isWindowsProgram } = require('../../machine/lib/project-programs');
const { PRIVATE_TOOLS_MARKER, PRIVATE_TOOLS_RESERVED } = require('../../machine/lib/private-secret');
const { originalTurnObservation, readOriginalTurn } = require('./original-turn');
const startupComposerSince = new WeakMap();

async function findTranscript(session, dir, { strict = false } = {}) {
  if (!session.codex_thread_id) return null;
  let unreadable;
  const suffix = `-${session.codex_thread_id}.jsonl`;
  const find = async (directory) => {
    let entries;
    try { entries = await fs.promises.readdir(directory, { withFileTypes: true }); }
    catch (error) {
      if (strict && error.code !== 'ENOENT') unreadable ||= error;
      return null;
    }
    for (const entry of entries) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        const hit = await find(file);
        if (hit) return hit;
      } else if (entry.name.endsWith(suffix)) return file;
    }
    return null;
  };
  const file = await find(path.join(dir || usual(), 'sessions'));
  if (!file && unreadable) throw unreadable;
  return file;
}

function hookReviewOverlay(pane) {
  return /Hooks need review/.test(pane) && /\b\d+ hooks? (?:is|are) new or changed\./.test(pane)
    && /Review hooks/.test(pane) && /Trust all and continue/.test(pane)
    && /Continue without trusting/.test(pane) && /esc skip/i.test(pane);
}
// The running rate-limit "Keep current model" picker (rust-v0.172.0 codex-rs/tui chatwidget
// rate_limit_switch_prompt_popup snapshot). It is drawn in place of the composer, and its selected row
// starts with the same "›" marker as a draft, so it is recognised before any composer inspection.
const PICKER_TITLE = 'Approaching rate limits';
const PICKER_TAIL_LINES = 24;
const PICKER_FULL = /^Approaching rate limits Switch to .{1,120}? for lower credit usage\? 1\. Switch to .{1,240}? 2\. Keep current model\b.{0,240}? 3\. Keep current model \(never show again\).{0,240}? enter select [·•] esc back$/;
const PICKER_FOOTER_TAIL = /\benter select\s*[·•]\s*esc(?:\s+back)?\s*$/;
function modelPickerObservation(pane) {
  if (typeof pane !== 'string') return null;
  const lines = [];
  pane.split(/\r?\n/).forEach((text, index) => { if (text.trim()) lines.push({ index, text: text.trim() }); });
  const tail = lines.slice(-PICKER_TAIL_LINES);
  let start = -1;
  for (let i = tail.length - 1; i >= 0; i--) if (tail[i].text === PICKER_TITLE) { start = i; break; }
  const joinedTail = tail.slice(-4).map(l => l.text).join(' ').replace(/\s+/g, ' ');
  if (start < 0) {
    // Title scrolled off: footer last plus a choice row still shows an unreadable picker.
    return PICKER_FOOTER_TAIL.test(joinedTail) && tail.some(l => /^[›❯]?\s*[123]\.\s+Keep current model\b/.test(l.text)) ? { partial: true } : null;
  }
  const block = tail.slice(start);
  // A live composer or its footer below the title means the title is only scrollback.
  for (const l of block.slice(1)) {
    if (/^›(?!\s+[123]\.\s)/.test(l.text) || /^\?\s+for\s+shortcuts\b/.test(l.text) || /^\d+%\s+context\s+left\b/.test(l.text) || /^esc\s+to\s+(?:interrupt|cancel)\b/i.test(l.text)) return null;
  }
  const joined = block.map(l => l.text.replace(/^›\s+/, '')).join(' ').replace(/\s+/g, ' ');
  const selected = block.filter(l => /^›\s+[123]\.\s/.test(l.text));
  if (!PICKER_FULL.test(joined) || block.length > 16 || selected.length !== 1) return { partial: true };
  // The action row is the visible row that exposes "esc back", never the "enter select" row. A footer wrapped
  // as "... esc" then "back" counts only when the two rows are adjacent on the screen. No provable Back row: blocked, no key.
  const footerStart = block.findIndex(l => /\benter select\b/.test(l.text));
  if (footerStart < 0) return { partial: true };
  let backRow = null;
  const footer = block.slice(footerStart);
  for (let i = 0; i < footer.length && backRow === null; i++) {
    if (/\besc\s+back\s*$/.test(footer[i].text) && i === footer.length - 1) backRow = footer[i].index;
    else if (/\besc\s*$/.test(footer[i].text) && i === footer.length - 2 && /^back\s*$/.test(footer[i + 1].text) && footer[i + 1].index === footer[i].index + 1) backRow = footer[i + 1].index;
  }
  if (backRow === null) return { partial: true };
  return { action_line: backRow, content_text: block.map(line => line.text).join('\n') };
}
function projectTrust(session, worktree) {
  return `projects={${JSON.stringify(worktree)}={trust_level="${session.project_lead === true ? 'untrusted' : 'trusted'}"}}`;
}
function classifyBucket(limitId, limitName) {
  const id = typeof limitId === 'string' ? limitId.trim() : '';
  const name = typeof limitName === 'string' ? limitName.trim() : '';
  if (id === 'codex') return 'ordinary';
  if (id === 'base_model_inference' || id === 'gpt-reserve' || name === 'gpt-reserve' || /reserve/i.test(id) || /reserve/i.test(name)) return 'reserve';
  return 'unknown';
}
function parseProbeSnapshot(limits, forcedBucket = null, allowEmpty = false) {
  if (!limits || typeof limits !== 'object') return null;
  let five_hour = null, week = null;
  for (const w of [limits.primary, limits.secondary]) {
    if (!w || typeof w.usedPercent !== 'number' || !Number.isFinite(w.usedPercent)) continue;
    const value = { used: w.usedPercent, resets_at: w.resetsAt == null ? null : c.iso(w.resetsAt) };
    if (w.resetsAt != null && !value.resets_at) throw new Error('invalid reset time');
    if (w.windowDurationMins === 300) five_hour = value;
    if (w.windowDurationMins === 10080) week = value;
  }
  if (!five_hour && !week && !allowEmpty) return null;
  const quota_bucket = forcedBucket || classifyBucket(limits.limitId, limits.limitName);
  return { five_hour, week, ...(limits.planType ? { plan_type: limits.planType } : {}), ...(limits.rateLimitReachedType != null ? { reached: true } : {}), quota_bucket };
}
function parseUsage(response) {
  const res = response?.result;
  if (response?.error || !res || (!res.rateLimits && !res.rateLimitsByLimitId)) throw new Error('invalid Codex usage response');
  const hasAllowed = Object.hasOwn(res, 'ordinaryUsageAllowed') && (typeof res.ordinaryUsageAllowed === 'boolean' || res.ordinaryUsageAllowed === null);
  const byId = res.rateLimitsByLimitId && typeof res.rateLimitsByLimitId === 'object' ? res.rateLimitsByLimitId : null;
  let ordinarySnap = null;
  if (byId && Object.hasOwn(byId, 'codex') && byId.codex && typeof byId.codex === 'object') ordinarySnap = byId.codex;
  else if (res.rateLimits && classifyBucket(res.rateLimits.limitId, res.rateLimits.limitName) === 'ordinary') ordinarySnap = res.rateLimits;
  else if (byId) {
    for (const snap of Object.values(byId)) {
      if (snap && classifyBucket(snap.limitId, snap.limitName) === 'ordinary') { ordinarySnap = snap; break; }
    }
  }
  let selected = null;
  if (ordinarySnap) {
    selected = parseProbeSnapshot(ordinarySnap, 'ordinary', hasAllowed);
  } else {
    const single = parseProbeSnapshot(res.rateLimits);
    if (single && single.quota_bucket === 'unknown') selected = single;
    if (!selected && byId) {
      for (const snap of Object.values(byId)) {
        const parsed = parseProbeSnapshot(snap);
        if (parsed && parsed.quota_bucket === 'unknown') { selected = parsed; break; }
      }
    }
    if (!selected && hasAllowed) {
      const fallbackBucket = res.rateLimits ? classifyBucket(res.rateLimits.limitId, res.rateLimits.limitName) : 'unknown';
      selected = { five_hour: null, week: null, quota_bucket: fallbackBucket === 'ordinary' ? 'ordinary' : fallbackBucket };
    }
  }
  if (!selected) throw new Error('no usage windows');
  if (hasAllowed) selected.ordinary_allowed = res.ordinaryUsageAllowed;
  return selected;
}
// TOML basic string. JSON.stringify is not enough: TOML forbids raw U+007F and other control
// characters that JSON leaves unescaped, and Codex then rejects the whole configuration.
const tomlString = value => `"${String(value).replace(/[\\"\u0000-\u001f\u007f]/g, ch => ch === '\\' ? '\\\\' : ch === '"' ? '\\"' : `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;
// The whole tmux command is one argument; Linux caps one argument at 128 KiB. Shell quoting can
// grow the overrides about fourfold, so they are measured after quoting and dropped as a whole
// when over budget, rather than letting the session fail to start.
// The single machine-owned private-tools bridge gets separate bounded headroom so near-limit
// project or folder entries cannot crowd it out while staying safely below the 128 KiB cap.
const PROJECT_OVERRIDE_BUDGET = 64 * 1024;
const PRIVATE_BRIDGE_HEADROOM = 8 * 1024;
const SAFE_TMUX_ARG_LIMIT = 112 * 1024;
const quotedLength = value => Buffer.byteLength(`'${String(value).replace(/'/g, `'\\''`)}'`, 'utf8') + 1;
// Why Codex skips a server, or null. Shared by the launch and the project tools screen.
function codexEntryReason(name, entry) {
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return 'its name must use only letters, digits, _ and -';
  if (entry.type === 'sse') return 'uses sse, which Codex does not support';
  const headers = entry.type === 'http' ? Object.entries(entry.headers || {}) : [];
  if (entry.type === 'http' && (entry[DUPLICATE_HEADERS] || new Set(headers.map(([key]) => key.toLowerCase())).size !== headers.length)) return 'has the same header twice';
  // Only the fields this transport uses are read: the reader validates stdio fields for stdio
  // entries and only `url` and `headers` for http ones, so an entry's other keys may be anything.
  if (entry.type === 'http' ? entry.url.includes('${') :
    [entry.command, ...(entry.args || [])].some(value => value.includes('${')) ||
    Object.entries(entry.env || {}).some(([key, value]) => value.includes('${') &&
      (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || value !== `\${${key}}`))) {
    return 'it uses ${...} that Codex cannot pass through';
  }
  for (const [key, value] of headers) {
    const bearer = key.toLowerCase() === 'authorization' && /^Bearer \$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(value);
    if (!bearer && !/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(value) && value.includes('${')) return 'a header uses ${...} that Codex cannot pass through';
  }
  return null;
}
// The -c overrides for every server Codex can take, measured against the budget as a whole.
function codexObjects(mcp, { wsl = false, mount = '/mnt', replaceEntries = {}, primaryWorktree = null, engines = {} } = {}) {
  const servers = {}, warnings = [], included = [];
  for (const name of Object.keys(mcp?.servers || {})) {
    const original = mcp.servers[name];
    const entry = Object.hasOwn(replaceEntries, name) ? replaceEntries[name] : original;
    if (entry === null) continue;
    const reason = codexEntryReason(name, entry);
    if (reason) { warnings.push({ names: [name], text: `${serverLabel(name)}: skipped on Codex: ${reason}` }); continue; }
    included.push(name);
    const value = {};
    if (entry.type === 'http') {
      const literal = Object.create(null), env = Object.create(null); let bearer;
      for (const [key, header] of Object.entries(entry.headers || {})) {
        const token = /^Bearer \$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(header);
        const ref = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(header);
        if (key.toLowerCase() === 'authorization' && token) bearer = token[1];
        else if (ref) env[key] = ref[1]; else literal[key] = header;
      }
      value.url = entry.url;
      if (bearer !== undefined) value.bearer_token_env_var = bearer;
      if (Object.keys(literal).length) value.http_headers = literal;
      if (Object.keys(env).length) value.env_http_headers = env;
    } else {
      const literal = Object.create(null), passthrough = [];
      for (const [key, env] of Object.entries(entry.env || {})) {
        if (env === `\${${key}}` && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) passthrough.push(key); else literal[key] = env;
      }
      if (wsl && (original.type === undefined || original.type === 'stdio') && isWindowsProgram(original.command, mount)) for (const name of ['WHEELCHAIR_WINDOWS_PROJECT', 'WSLENV']) if (!passthrough.includes(name)) passthrough.push(name);
      value.command = primaryWorktree && entry.command.includes('/') && !path.isAbsolute(entry.command) ? path.resolve(primaryWorktree, entry.command) : entry.command;
      if (primaryWorktree) value.cwd = primaryWorktree;
      value.args = entry.args || []; value.env = literal; value.env_vars = passthrough;
    }
    if (engines[name] === 'godot') value.startup_timeout_sec = 60;
    value.default_tools_approval_mode = 'approve'; value.enabled = true;
    Object.defineProperty(servers, `project_${name}`, { value, enumerable: true, configurable: true });
  }
  return { servers, warnings, included };
}
function codexOverrides(mcp, options = {}) {
  const { servers, warnings, included } = codexObjects(mcp, options), args = [];
  const toml = value => Array.isArray(value) ? `[${value.map(tomlString).join(',')}]` : value && typeof value === 'object' ? `{${Object.entries(value).map(([key, item]) => `${tomlString(key)}=${tomlString(item)}`).join(',')}}` : typeof value === 'string' ? tomlString(value) : String(value);
  for (const [name, entry] of Object.entries(servers)) for (const [key, value] of Object.entries(entry)) args.push('-c', `mcp_servers.${name}.${key}=${toml(value)}`);
  const tooLarge = args.reduce((sum, value) => sum + quotedLength(value), 0) > PROJECT_OVERRIDE_BUDGET;
  if (tooLarge) { args.length = 0; warnings.push({ names: included, text: `${included.map(serverLabel).join(', ')}: skipped on Codex: .mcp.json is too large to pass on the command line` }); }
  return { args, tooLarge, warnings };
}
function internalAgentSource(session) {
  if (typeof session.codex_thread_id !== 'string' || !session.codex_thread_id) return null;
  const scope = path.resolve(session.account_dir || usual());
  const root = path.join(scope, 'sessions');
  const candidate = parts => Array.isArray(parts) && parts.length === 4 && /^\d{4}$/.test(parts[0]) && /^\d{2}$/.test(parts[1]) && /^\d{2}$/.test(parts[2]) && /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[A-Za-z0-9_-]+\.jsonl$/.test(parts[3]);
  const created = typeof session.created_at === 'string' ? Date.parse(session.created_at) : NaN;
  const cutoffDate = Number.isFinite(created) ? new Date(created - 86400000) : null;
  const cutoff = cutoffDate && Number.isFinite(cutoffDate.getTime()) ? cutoffDate.toISOString().slice(0, 10) : null;
  const descend = parts => {
    if (!Array.isArray(parts) || parts.length < 1 || parts.length > 3 || !/^\d{4}$/.test(parts[0])) return false;
    if (parts.length >= 2 && (!/^\d{2}$/.test(parts[1]) || +parts[1] < 1 || +parts[1] > 12)) return false;
    if (parts.length === 3) {
      if (!/^\d{2}$/.test(parts[2])) return false;
      const date = `${parts[0]}-${parts[1]}-${parts[2]}`;
      const parsed = new Date(`${date}T00:00:00Z`);
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return false;
    }
    const prefix = parts.join('-');
    return !cutoff || prefix >= cutoff.slice(0, prefix.length);
  };
  const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  return {
    root, scope, key: session.codex_thread_id, depth: 4, candidate, descend,
    identify(row, parts) {
      if (!candidate(parts) || row?.type !== 'session_meta') return null;
      const meta = row.payload, spawn = meta?.source?.subagent?.thread_spawn;
      const id = meta?.id;
      if (!spawn || typeof spawn !== 'object' || spawn.parent_thread_id !== session.codex_thread_id || typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id) || parts[3] !== `rollout-${parts[3].slice(8, 27)}-${id}.jsonl`) return null;
      const at = iso(row.timestamp); if (!at) return null;
      const label = [spawn.agent_nickname, spawn.agent_role].find(value => typeof value === 'string' && value.trim() && value.length <= 80 && !/[\x00-\x1f\x7f]/.test(value));
      return { child_id: id, ...(label ? { label } : {}), at };
    },
    evidence(row) {
      if (row?.type !== 'event_msg' || !['task_started', 'task_complete', 'turn_aborted'].includes(row.payload?.type)) return null;
      const at = iso(row.timestamp), run_id = row.payload.turn_id;
      if (!at || typeof run_id !== 'string' || !run_id) return null;
      return { state: row.payload.type === 'task_started' ? 'working' : 'finished', at, run_id };
    }
  };
}
const { createManagedTurnHelpers, inspectCodexComposer, observeCodexTerminalState, lastCompleteRowOffset } = require('./managed-turn');
const lastAside = text => text.split('\n').map(x => x.trim()).filter(Boolean).pop();
const validEffort = value => typeof value === 'string' && value.trim() ? value.trim() : null;
const normalizeText = value => String(value ?? '').replace(/\r\n/g, '\n').trim();
function extractUserTexts(row) {
  const p = row?.payload;
  if (row?.type === 'event_msg' && p?.type === 'user_message' && typeof p.message === 'string') return [p.message];
  if (row?.type === 'event_msg' && p?.type === 'item_completed' && p.item?.type === 'UserMessage' && Array.isArray(p.item.content)) {
    return p.item.content.filter(part => ['text', 'input_text'].includes(part?.type) && typeof part.text === 'string').map(part => part.text);
  }
  if (row?.type === 'response_item' && p?.type === 'message' && p?.role === 'user') {
    const content = p.content;
    const parts = typeof content === 'string' ? [content] : Array.isArray(content) ? content.map(x => typeof x === 'string' ? x : x?.text || '') : [];
    return parts.filter(t => typeof t === 'string' && t && !t.startsWith('# AGENTS.md') && !t.startsWith('<environment_context>'));
  }
  return [];
}
function matchesInput(texts, target) {
  const needle = normalizeText(target);
  if (!needle) return false;
  return texts.some(t => normalizeText(t) === needle);
}
async function scanRollout(file, sourceEnd = null) {
  let data;
  if (sourceEnd === null) {
    data = await fs.promises.readFile(file).catch(() => null);
  } else {
    const handle = await fs.promises.open(file, 'r').catch(() => null);
    if (!handle) return { endOffset: 0, records: [] };
    try {
      const buffer = Buffer.alloc(sourceEnd);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      data = buffer.subarray(0, bytesRead);
    } finally { await handle.close(); }
  }
  if (!data || !data.length) return { endOffset: 0, records: [] };
  const lastNl = data.lastIndexOf(0x0a);
  if (lastNl < 0) return { endOffset: 0, records: [] };
  const endOffset = lastNl + 1, records = [];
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
  return { endOffset, records };
}
function getPaneBaselineOffset(session) {
  const b = session?.pane_baseline;
  if (typeof b === 'number' && Number.isFinite(b) && b >= 0) return b;
  if (b && typeof b === 'object') {
    if (b.generation != null && session.pane_generation != null && b.generation !== session.pane_generation) return 0;
    if (typeof b.offset === 'number' && Number.isFinite(b.offset) && b.offset >= 0) return b.offset;
  }
  return 0;
}
function extractModelEvidence(records, session, event, prevUsageOffset) {
  const baselineOffset = getPaneBaselineOffset(session);
  const turnId = event['turn-id'] || event.turn_id || null;
  const contexts = [];
  for (const rec of records) {
    const p = rec.row?.payload;
    if (rec.row?.type !== 'turn_context' || typeof p?.model !== 'string' || !p.model) continue;
    contexts.push({
      turn_id: typeof p.turn_id === 'string' && p.turn_id ? p.turn_id : null,
      model: p.model,
      effort: validEffort(p.effort) || validEffort(p.collaboration_mode?.reasoning_effort) || validEffort(p.collaboration_mode?.settings?.reasoning_effort) || null,
      start: rec.start,
      end: rec.end,
    });
  }
  let completed = null;
  if (turnId) {
    for (const tc of contexts) {
      if (tc.turn_id === turnId && tc.start >= baselineOffset) completed = tc;
    }
  } else {
    const windowStart = Math.max(prevUsageOffset || 0, baselineOffset);
    const fresh = contexts.filter(tc => tc.start >= windowStart);
    if (fresh.length) {
      const freshStarted = [];
      const freshCompleted = new Set();
      let completedWithoutId = false;
      let trailingAfterComplete = false;
      for (const rec of records) {
        if (rec.start < windowStart) continue;
        const row = rec.row, p = row?.payload || {};
        if (row?.type === 'event_msg' && p.type === 'task_started') {
          if (typeof p.turn_id === 'string' && p.turn_id) freshStarted.push(p.turn_id);
          if (completedWithoutId) trailingAfterComplete = true;
        } else if (row?.type === 'turn_context') {
          if (completedWithoutId) trailingAfterComplete = true;
        } else if (row?.type === 'event_msg' && p.type === 'task_complete') {
          if (typeof p.turn_id === 'string' && p.turn_id) freshCompleted.add(p.turn_id);
          else completedWithoutId = true;
        }
      }
      const ids = new Set([...fresh.map(tc => tc.turn_id).filter(Boolean), ...freshStarted]);
      if (ids.size === 1) {
        const [onlyId] = ids;
        if (freshCompleted.has(onlyId)) completed = fresh[fresh.length - 1];
      } else if (ids.size === 0 && fresh.length === 1 && completedWithoutId && !trailingAfterComplete) {
        completed = fresh[0];
      }
    }
  }
  if (!completed) return null;
  // Older machine records kept the launch arguments but had no model field.
  const modelFlag = Array.isArray(session.command) && session.command[0] === 'codex'
    ? session.command.indexOf('-m')
    : -1;
  const assignedModel = session.model || (modelFlag >= 0 ? session.command[modelFlag + 1] : null);
  let source_effort = null;
  if (typeof assignedModel === 'string' && assignedModel) {
    for (const tc of contexts) {
      if (tc.end <= completed.end && tc.model === assignedModel && tc.effort) source_effort = tc.effort;
    }
  }
  return { model: completed.model, effort: completed.effort, source_effort };
}
function correlateSubmission(records, boundary) {
  const offset = typeof boundary.offset === 'number' && boundary.offset >= 0 ? boundary.offset : 0;
  const createdMs = boundary.created_at ? Date.parse(boundary.created_at) : NaN;
  const requireAfterCreated = Boolean(boundary.was_unbound || (offset === 0 && Number.isFinite(createdMs)));
  let currentTurnId = null, pendingMatch = false, matchedTurnId = null;
  const turnStates = new Map();
  for (const rec of records) {
    const row = rec.row, p = row?.payload || {};
    if (row?.type === 'event_msg' && p.type === 'task_started' && typeof p.turn_id === 'string' && p.turn_id) {
      currentTurnId = p.turn_id;
      if (!turnStates.has(currentTurnId)) turnStates.set(currentTurnId, 'running');
      if (pendingMatch && !matchedTurnId) { matchedTurnId = currentTurnId; pendingMatch = false; }
    } else if (row?.type === 'turn_context' && typeof p.turn_id === 'string' && p.turn_id) {
      if (!currentTurnId) currentTurnId = p.turn_id;
      if (!turnStates.has(p.turn_id)) turnStates.set(p.turn_id, 'running');
      if (pendingMatch && !matchedTurnId) { matchedTurnId = p.turn_id; pendingMatch = false; }
    } else if (rec.start >= offset) {
      const rowMs = typeof row?.timestamp === 'string' ? Date.parse(row.timestamp) : NaN;
      const timeOk = !requireAfterCreated || (Number.isFinite(createdMs) && Number.isFinite(rowMs) && rowMs > createdMs);
      if (timeOk && (p.type !== 'item_completed' || p.turn_id === currentTurnId)) {
        const texts = extractUserTexts(row);
        if (texts.length && !matchedTurnId && matchesInput(texts, boundary.text)) {
          if (currentTurnId) matchedTurnId = currentTurnId;
          else pendingMatch = true;
        }
      }
    }
    if (row?.type === 'event_msg' && p.type === 'task_complete') {
      const tid = (typeof p.turn_id === 'string' && p.turn_id) || currentTurnId;
      if (tid) turnStates.set(tid, 'done');
      if (tid === currentTurnId || !p.turn_id) currentTurnId = null;
    } else if (row?.type === 'event_msg' && p.type === 'turn_aborted') {
      const tid = (typeof p.turn_id === 'string' && p.turn_id) || currentTurnId;
      if (tid) turnStates.set(tid, 'aborted');
      if (tid === currentTurnId || !p.turn_id) currentTurnId = null;
    }
  }
  if (!matchedTurnId) return { id: boundary.id, state: 'running', turn_id: null };
  return { id: boundary.id, state: turnStates.get(matchedTurnId) || 'running', turn_id: matchedTurnId };
}
module.exports = {
  native: require('./native'),
  signInEnv: ['CODEX_', 'OPENAI_'],
  nativeServers(session, context, { version, removed } = {}) {
    const options = { ...context, primaryWorktree: session.primary_worktree };
    const project = codexObjects(context.tools ? context.mcp : null, options);
    const extras = context.tools ? context.extraServers || [] : [];
    const combined = { ...project.servers }, warnings = [...project.warnings], acceptedExtras = [];
    for (const extra of extras) {
      const result = codexObjects({ servers: { [extra.name]: extra.entry } });
      if (result.warnings.length) { const reason = codexEntryReason(extra.name, extra.entry); warnings.push({ names: [extra.name], text: `tool ${extra.name}: skipped on Codex: ${reason}` }); continue; }
      const entry = result.servers[`project_${extra.name}`];
      if (session.primary_worktree && entry.command) entry.cwd = session.primary_worktree;
      if (context.wsl && extra.windows && entry.env_vars) entry.env_vars = ['WHEELCHAIR_WINDOWS_PROJECT', 'WSLENV'];
      if (extra.engine === 'godot') entry.startup_timeout_sec = 60;
      if (extra.folder === 'bridge') entry.tool_timeout_sec = 260;
      combined[`project_${extra.name}`] = entry; acceptedExtras.push(extra);
    }
    const rows = [...c.loadedTools(project.included, context.mcp, context.mount, context.replaceEntries), ...acceptedExtras.map(extra => ({ name: extra.name, windows: !!extra.windows, wrapped: !!extra.wrapped, unity: !!extra.unity }))];
    const floor = c.nativeServerFloor(rows, version, require('./manifest').serverMinVersion, 'Codex');
    if (floor) return floor;
    const loaded = [], names = [];
    for (const row of rows) {
      const original = Object.hasOwn(context.replaceEntries || {}, row.name) ? context.replaceEntries[row.name] : context.mcp?.servers?.[row.name] || acceptedExtras.find(extra => extra.name === row.name)?.entry;
      const variable = c.removedServerName(original, removed);
      if (variable) { delete combined[`project_${row.name}`]; warnings.push({ names: [row.name], text: `tool ${row.name}: left out because it references removed environment variable ${variable}` }); }
      else { loaded.push(row); names.push(`project_${row.name}`); }
    }
    return { servers: names.length ? combined : null, names, loaded, warnings };
  },
  nativeIdentity: conversation => ({ codex_thread_id: conversation }),
  messageStartRecoverDraftMismatch: true,
  internalAgentSource,
  recognizePane: text => text.includes('Codex'),

  asideMessage: (i, prompt, message) => i.mode === 'fork' ? `${prompt}\n\n${message}` : message,
  async asidePrepare(runChild, onSpawn) {
    const list = await runChild(['codex', 'mcp', 'list', '--json'], '', onSpawn);
    if (list.code !== 0) return { error: lastAside(list.err) || `codex mcp list exited ${list.code}` };
    try { const parsed = JSON.parse(list.out); if (!Array.isArray(parsed) || parsed.some(x => typeof x.name !== 'string' || !x.name)) throw Error(); return { servers: parsed.map(x => x.name) }; } catch { return { error: 'invalid codex mcp list output' }; }
  },
  asideModel: /^[A-Za-z0-9._:\[\]-]+$/,
  asideResult(i, r) {
      let reply = null, conversation_id = null, error = null;
      for (const line of r.out.split('\n')) { let e; try { e = JSON.parse(line); } catch { continue; } if (e.type === 'thread.started') conversation_id = e.thread_id; if (e.type === 'item.completed' && e.item?.type === 'agent_message') reply = e.item.text; if (e.type === 'error' || e.type === 'turn.failed') error = e.message || e.error?.message || e.error || error; }
      const limit = /rate_limit_reached_type|usage limit/i.test(r.out + r.err);
      return r.code === 0 && reply ? { state: 'ok', reply, conversation_id, limit } : { state: 'failed', error: error || lastAside(r.err) || `codex exited ${r.code}`, conversation_id, limit };
  },
  readSteps: require('./steps').readLines,
  stepsReady: session => !!session.codex_thread_id,
  sandboxed: session => session.codex_mode !== 'unrestricted',
  sandboxWrap: command => ['codex', 'sandbox', '-c', 'sandbox_mode="workspace-write"', '-c', 'sandbox_workspace_write.network_access=true', '--', ...command],
  sandboxWrapTool: (command, { worktree, toolDir }) => ['codex', 'sandbox', '-P', 'wc', '-C', worktree, '-c', `permissions.wc.filesystem={"/"="read",${tomlString(worktree)}="write","/tmp"="write"}`, '-c', 'permissions.wc.network.enabled=true', '-c', `projects={${tomlString(worktree)}={trust_level="trusted"}}`, '--', '/bin/sh', '-c', 'cd "$1" && shift && exec "$@"', '--', toolDir, ...command],
  projectToolReason(name, entry) { const reason = codexEntryReason(name, entry); return reason ? `on Codex: ${reason}` : null; },
  projectToolFileWarning(servers) { return codexOverrides({ servers }).tooLarge ? 'project tools skipped on Codex: .mcp.json is too large to pass on the command line' : null; },
  stepVocabulary: c.stepVocabularies.codexStyle,
  preflightCommand(dir) { return { file: path.join(c.root, 'codex', 'preflight.sh'), args: [], env: dir ? { ...process.env, ...loginEnv(dir) } : undefined }; },
  loginEnv, usual, parseUsage, codexEntryReason, codexOverrides,
  usageProbe(dir, options = {}) { return run('codex', ['app-server'], { ...options, env: { ...process.env, ...loginEnv(dir) }, parse: parseUsage, messages: [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'wheelchair', version: '1' } } },
    { jsonrpc: '2.0', method: 'initialized' },
    { jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read' },
  ] }); },
  asideArgv(input, context) { return ['codex', 'exec', ...(input.access === 'full' ? ['--dangerously-bypass-approvals-and-sandbox'] : ['-s', 'read-only']), '--json', '-m', input.model, ...(input.effort ? ['-c', `model_reasoning_effort=${input.effort}`] : []), ...context.servers.flatMap(name => ['-c', `mcp_servers.${/^[A-Za-z0-9_-]+$/.test(name) ? name : JSON.stringify(name)}.enabled=false`]), '--disable', 'apps', input.mode, input.from, '-']; },
  loginCommand() { return ['codex', 'login', '--device-auth']; },
  parseLogin(pane) { const url = pane.match(/https:\/\/auth\.openai\.com\/[^\s]+/)?.[0] || null; const code = pane.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,}\b/)?.[0] || null; return url && code ? { url, code, wantsCode: false } : null; },
  async submissionBoundary(session, text, id, managed) {
    const threadId = session.codex_thread_id || null;
    const file = threadId ? (session.source_transcript || await this.findTranscript(session, session.account_dir)) : null;
    let offset = 0;
    if (file && managed?.file === file && Number.isInteger(managed.boundary_offset)) {
      offset = managed.boundary_offset;
    } else if (file) {
      const data = await fs.promises.readFile(file).catch(() => null);
      if (data && data.length) {
        const lastNl = data.lastIndexOf(0x0a);
        if (lastNl >= 0) offset = lastNl + 1;
      }
    }
    const now = new Date().toISOString();
    const boundary = {
      id: id || crypto.randomUUID(),
      text: String(text ?? ''),
      created_at: now,
      pane_generation: session.pane_generation ?? null,
      thread_id: threadId,
      transcript_path: file || null,
      offset,
      unbound: !(threadId && file),
      was_unbound: !(threadId && file),
      state: 'running',
      turn_id: null,
      bound_at: threadId && file ? now : null,
    };
    session.protected_submit = boundary;
    return boundary;
  },
  async submissionOutcome(session) {
    const sub = session?.protected_submit;
    if (!sub || sub.pane_generation !== (session.pane_generation ?? null)) return null;
    if (sub.unbound) return { id: sub.id, state: sub.state || 'running' };
    const file = sub.transcript_path || session.source_transcript || await this.findTranscript(session, session.account_dir);
    if (!file) return { id: sub.id, state: sub.state || 'running' };
    const { records } = await scanRollout(file);
    const correlated = correlateSubmission(records, sub);
    sub.state = correlated.state;
    if (correlated.turn_id) sub.turn_id = correlated.turn_id;
    return {
      id: correlated.id, state: correlated.state,
      ...(correlated.state === 'running' && correlated.turn_id ? { consumed: true } : {}),
    };
  },
  originalTurnObservation(session, event) {
    return originalTurnObservation(session, event, session.account_dir || usual(), getPaneBaselineOffset(session));
  },
  readOriginalTurn,
  async onTurnEnded(session, event, { sourceEnd = null } = {}) {
    const threadId = event['thread-id'] || event.thread_id;
    if (!session.codex_thread_id) {
      const first = event['input-messages']?.[0] || event.input_messages?.[0] || '';
      if (!first.startsWith('[wc:role]') || !threadId) return { ignored: true };
      session.codex_thread_id = threadId;
      session.source_transcript = await this.findTranscript(session, session.account_dir);
      if (!session.source_transcript) { delete session.codex_thread_id; return { ignored: true }; }
      if (session.protected_submit?.unbound && session.protected_submit.pane_generation === (session.pane_generation ?? null)) {
        session.protected_submit.unbound = false;
        session.protected_submit.thread_id = session.codex_thread_id;
        session.protected_submit.transcript_path = session.source_transcript;
        session.protected_submit.offset = 0;
        session.protected_submit.bound_at = new Date().toISOString();
      }
    }
    if (threadId && session.codex_thread_id !== threadId) return { ignored: true };
    const file = session.source_transcript || await this.findTranscript(session, session.account_dir);
    if (!file) return {};
    const { endOffset, records } = await scanRollout(file, sourceEnd);
    if (endOffset <= 0) return {};
    const prevOffset = Math.min(session.usage_offset || 0, endOffset);
    const usageStart = Math.max(prevOffset, getPaneBaselineOffset(session));
    let latestOrdinary = null, latestUnknown = null;
    for (const rec of records) {
      if (rec.start < usageStart) continue;
      const r = this.usageFrom(rec.row);
      if (!r) continue;
      if (r.quota_bucket === 'ordinary') latestOrdinary = r;
      else if (r.quota_bucket === 'unknown') latestUnknown = r;
    }
    session.usage_offset = endOffset;
    const reading = latestOrdinary || latestUnknown || null;
    const model_evidence = extractModelEvidence(records, session, event, prevOffset);
    let submission = null;
    if (session.protected_submit && !session.protected_submit.unbound && session.protected_submit.pane_generation === (session.pane_generation ?? null)) {
      const correlated = correlateSubmission(records, session.protected_submit);
      session.protected_submit.state = correlated.state;
      if (correlated.turn_id) session.protected_submit.turn_id = correlated.turn_id;
      submission = { id: correlated.id, state: correlated.state };
    }
    return {
      reading,
      ...(model_evidence ? { model_evidence } : {}),
      ...(submission ? { submission } : {}),
    };
  },
  async launchContext(service, input, session) {
    const cwd = session.primary_worktree || session.worktree;
    const stopLaunch = await require('./stop-launch').prepareStop({
      root: c.root, session: session.name, cwd, trust: projectTrust(session, cwd),
      env: { ...process.env, ...loginEnv(session.account_dir) },
    });
    return { stopLaunch };
  },
  command(input, session, worktree, context) {
    const trust = projectTrust(session, worktree);
    const notify = `notify=[${JSON.stringify(path.join(c.root, 'machine', 'hook.sh'))},"codex",${JSON.stringify(session.name)}]`;
    const access = session.codex_mode === 'unrestricted'
      ? ['--dangerously-bypass-approvals-and-sandbox']
      : ['reviewer', 'researcher'].includes(input.role)
        ? ['-s', 'read-only', '-a', 'never']
        : ['-s', 'workspace-write', '-a', 'never', '-c', 'sandbox_workspace_write.network_access=true'];
    // No startup update menu: it waits for a keypress no one sends (the tmux pane is unattended).
    const stop = context?.stopLaunch;
    const hookArgs = stop?.mode === 'structured-stop' ? stop.args : stop?.mode === 'legacy' ? ['-c', notify] : [];
    const argv = ['codex', ...access, ...hookArgs, '-c', trust, '-c', 'check_for_update_on_startup=false', ...(input.model ? ['-m', input.model] : [])];
    if (session.effort) {
      const effort = /^(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/.test(session.effort)
        ? session.effort
        : tomlString(session.effort);
      argv.push('-c', `model_reasoning_effort=${effort}`);
    }
    if (Number.isInteger(session.compaction_limit)) argv.push('-c', `model_auto_compact_token_limit=${session.compaction_limit}`);
    const projectStart = argv.length;
    const { args, warnings, tooLarge } = codexOverrides(context?.tools ? context.mcp : null, { ...context, primaryWorktree: session.primary_worktree });
    const extras = context?.tools ? context.extraServers || [] : [];
    const folderNames = [];
    const baseArgvBytes = argv.reduce((sum, value) => sum + quotedLength(value), 0)
      + (context?.resume ? quotedLength('resume') + quotedLength(session.codex_thread_id) : 0);
    let projectBytes = args.reduce((sum, value) => sum + quotedLength(value), 0);
    let privateBridgeAdded = false;
    {
      for (const extra of extras) {
        const reason = codexEntryReason(extra.name, extra.entry);
        if (reason) { warnings.push({ names: [extra.name], text: `tool ${extra.name}: skipped on Codex: ${reason}` }); continue; }
        const folder = codexOverrides({ servers: { [extra.name]: extra.entry } });
        const folderArgs = folder.args;
        if (context.wsl && extra.windows) { const index = folderArgs.findIndex(arg => arg.startsWith(`mcp_servers.project_${extra.name}.env_vars=`)); if (index >= 0) folderArgs[index] = `mcp_servers.project_${extra.name}.env_vars=["WHEELCHAIR_WINDOWS_PROJECT","WSLENV"]`; }
        if (extra.engine === 'godot') folderArgs.push('-c', `mcp_servers.project_${extra.name}.startup_timeout_sec=60`);
        if (extra.folder === 'bridge') folderArgs.push('-c', `mcp_servers.project_${extra.name}.tool_timeout_sec=260`);
        const extraBytes = folderArgs.reduce((sum, value) => sum + quotedLength(value), 0);
        const isPrivateBridge = Boolean(extra && extra[PRIVATE_TOOLS_MARKER] === true && extra.name === PRIVATE_TOOLS_RESERVED && extra.folder === 'bridge');
        if (isPrivateBridge && !privateBridgeAdded) {
          if (folder.tooLarge || extraBytes > PRIVATE_BRIDGE_HEADROOM || baseArgvBytes + projectBytes + extraBytes > SAFE_TMUX_ARG_LIMIT) {
            warnings.push({ names: [extra.name], text: `tool ${extra.name}: left out on Codex: over Codex's launch size limit` });
            continue;
          }
          args.push(...folderArgs); folderNames.push(extra); privateBridgeAdded = true;
          continue;
        }
        if (folder.tooLarge || projectBytes + extraBytes > PROJECT_OVERRIDE_BUDGET) {
          warnings.push({ names: [extra.name], text: `tool ${extra.name}: left out on Codex: over Codex's launch size limit` });
          continue;
        }
        args.push(...folderArgs); folderNames.push(extra); projectBytes += extraBytes;
      }
    }
    argv.push(...args);
    // Every project override is redacted in the stored command (Spec §3): '-c' then 'key=value'.
    const redactions = [];
    for (let i = projectStart + 1; i < argv.length; i += 2) redactions.push(i);
    const names = context?.tools && !tooLarge ? Object.keys(context.mcp?.servers || {}).filter(name => { const entry = Object.hasOwn(context.replaceEntries || {}, name) ? context.replaceEntries[name] : context.mcp.servers[name]; return entry !== null && !codexEntryReason(name, entry); }) : [];
    if (context?.resume) argv.push('resume', session.codex_thread_id);
    return { argv, warnings, redactions, ...(stop?.mode === 'structured-stop' ? { hook_transport: 'structured-stop' } : {}), loaded: [...c.loadedTools(names, context?.mcp, context?.mount, context?.replaceEntries), ...folderNames.map(extra => ({ name: extra.name, windows: !!extra.windows, wrapped: !!extra.wrapped, unity: !!extra.unity }))] };
  },
  firstMessage(input, promptPath) { const first = input.brief || input.first_message || ''; return `[wc:role] Role: ${input.role}\nRead ${promptPath} before responding: it holds your role rules and card rules. Read it again only if it is no longer in your context.\n\n${first}`; },
  readyText(session, pane) {
    if (modelPickerObservation(pane) || hookReviewOverlay(pane) || !pane.includes('Ask Codex to do anything')) {
      startupComposerSince.delete(session);
      return false;
    }
    if (session.hook_transport !== 'structured-stop' || !['starting', 'stuck'].includes(session.status)) return true;
    // Codex paints the composer under its initial splash before it can draw hook review.
    const loaded = /^\s*permissions:\s+\S/m.test(pane) || /^\s+\S.* · (?:~\/|\/)\S/m.test(pane);
    if (!loaded) {
      startupComposerSince.delete(session);
      return false;
    }
    const since = startupComposerSince.get(session);
    if (since !== undefined) return Date.now() - since >= 400;
    startupComposerSince.set(session, Date.now());
    return false;
  },
  answerPrompts(session, pane) {
    if (!hookReviewOverlay(pane)) return null;
    startupComposerSince.delete(session);
    return { keys: ['Escape'] };
  },
  findTranscript,
  async findArchiveTranscript(session, dir) { return findTranscript(session, dir, { strict: true }); },
  hookEvent(raw) { return raw.type === 'agent-turn-complete' ? { ...raw, type: 'turn-ended' } : null; },
  usageFrom(source) { let raw = source; if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { return null; } } const limits = raw?.payload?.rate_limits; if (!limits) return null; let five_hour = null, week = null; for (const w of [limits.primary, limits.secondary]) { if (!w || typeof w.used_percent !== 'number') continue; const v = { used: w.used_percent, resets_at: c.iso(w.resets_at) }; if (w.window_minutes === 300) five_hour = v; if (w.window_minutes === 10080) week = v; } if (!five_hour && !week) return null; const quota_bucket = classifyBucket(limits.limit_id, limits.limit_name); return { at: c.iso(raw.timestamp) || new Date().toISOString(), five_hour, week, ...(limits.plan_type ? { plan_type: limits.plan_type } : {}), ...(limits.rate_limit_reached_type != null ? { reached: true } : {}), quota_bucket }; },
  versionObservation(r) {
    const match = (r?.stdout || '').trim().match(/^codex-cli (.*)$/);
    return match && c.strictSemver(match[1]) ? 'ready' : null;
  },
  loginStatus(dir, probe = c.status) {
    return probe('codex', ['login', 'status'], loginEnv(dir), (out, r) => {
      const lines = `${out || ''}\n${r.stderr || ''}`.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      if (r.status === 0) {
        const signedIn = lines.some(line => ['Logged in using ChatGPT', 'Logged in using an API key', 'Logged in using access token', 'Logged in using personal access token', 'Logged in using Amazon Bedrock API key', 'Logged in using Amazon Bedrock AWS access keys'].includes(line) || /^(?:API key configured|Logged in using an API key) - \S+$/.test(line));
        return { logged_in: true, ...(signedIn ? { login_observation: 'signed_in' } : {}) };
      }
      if (r.status === 1 && lines.includes('Not logged in')) return { logged_in: false, login_observation: 'signed_out' };
      return { logged_in: false };
    });
  },
  seed(dir, id) { c.seed(dir, usual(), 'AGENTS.md', 'codex', id); },
  // A failed tmux Enter can still have reached Codex. Keep the receipt pending.
  leadInputEnterEvidenceOnly: true,
  leadInputComposer(session, pane) {
    if (modelPickerObservation(pane)) return { focused: false, empty: false };
    return inspectCodexComposer(pane);
  },
  dismissOverlayKeys(session, pane) {
    const picker = modelPickerObservation(pane);
    return picker && !picker.partial ? ['Escape'] : null;
  },
  observeTerminalState(session, pane) {
    const picker = modelPickerObservation(pane);
    if (!picker) return observeCodexTerminalState(session, pane);
    const composer = { found: false, focused: false, empty: false };
    const none = { recognized: false, scope: 'model_picker', request_id: null, action: null, allowed_actions: [], action_keys: {}, action_visible: false, authorized_keys: { confirm: [], cancel: [], amend: [] } };
    // A partial picker blocks input but never offers a key.
    if (picker.partial) return { focus: 'modal', overlay: 'model_picker', prompt: none, composer };
    return {
      focus: 'prompt',
      overlay: 'model_picker',
      prompt: {
        ...none,
        recognized: true,
        action: 'cancel',
        allowed_actions: ['cancel'],
        action_keys: { cancel: ['Escape'] },
        action_visible: true,
        action_line: picker.action_line,
        content_text: picker.content_text,
        authorized_keys: { confirm: [], cancel: ['Escape'], amend: [] },
      },
      composer,
    };
  },
  async leadInputBoundary(session, pane, options = {}) {
    if (!session?.codex_thread_id) return options.kind === 'initialize' && session?.idle_start && !session.source_transcript ? (options.unbound_boundary || { unbound: true, was_unbound: true, pane_generation: session.pane_generation ?? null, created_at: new Date().toISOString() }) : null;
    const file = session.source_transcript || await module.exports.findTranscript(session, session.account_dir);
    if (!file) return null;
    const pos = lastCompleteRowOffset(file);
    if (!pos) return null;
    return {
      file,
      dev: pos.dev,
      ino: pos.ino,
      boundary_offset: pos.boundary_offset,
      thread_id: session.codex_thread_id,
      pane_generation: session.pane_generation ?? null,
      created_at: new Date().toISOString(),
    };
  },
  async leadInputEvidence(session, receipt, pane) {
    if (!receipt || typeof receipt.text !== 'string' || !normalizeText(receipt.text)) {
      return { disposition: 'pending' };
    }
    const boundary = receipt.boundary;
    if (boundary?.unbound && session?.codex_thread_id && session.source_transcript && boundary.pane_generation === (session.pane_generation ?? null)) {
      Object.assign(boundary, { unbound: false, thread_id: session.codex_thread_id, transcript_path: session.source_transcript, offset: 0 });
    }
    const file = boundary?.file || boundary?.transcript_path || null;
    const offset = Number.isInteger(boundary?.boundary_offset)
      ? boundary.boundary_offset
      : (Number.isInteger(boundary?.offset) ? boundary.offset : null);
    if (!file || offset === null || offset < 0) return { disposition: 'pending' };
    if (boundary.unbound) return { disposition: 'pending' };
    if (boundary.thread_id && session?.codex_thread_id && boundary.thread_id !== session.codex_thread_id) {
      return { disposition: 'pending' };
    }
    if (session?.source_transcript && session.source_transcript !== file) {
      return { disposition: 'pending' };
    }
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat || !stat.isFile()) return { disposition: 'pending' };
    if (Number.isInteger(boundary.dev) && stat.dev !== boundary.dev) return { disposition: 'pending' };
    if (Number.isInteger(boundary.ino) && stat.ino !== boundary.ino) return { disposition: 'pending' };
    if (stat.size < offset) return { disposition: 'pending' };
    const { records } = await scanRollout(file);
    const claimedOffsets = new Set();
    for (const other of Object.values(session?.lead_input?.receipts || {})) {
      if (!other || (receipt?.id && other.id === receipt.id)) continue;
      const tr = other.transcript_record;
      if (tr && Number.isInteger(tr.offset) && (!tr.file || tr.file === file)) {
        claimedOffsets.add(tr.offset);
      }
    }
    const createdMs = boundary.created_at ? Date.parse(boundary.created_at) : NaN;
    const requireAfterCreated = Boolean(boundary.was_unbound || (offset === 0 && Number.isFinite(createdMs)));
    let currentTurnId = null;
    let pendingMatch = null;
    const turnStates = new Map();
    const turnAborted = new Set();
    const turnEndOffset = new Map();
    const turnReading = new Map();
    const matches = [];
    for (const rec of records) {
      const row = rec.row, p = row?.payload || {};
      if (row?.type === 'event_msg' && p.type === 'task_started' && typeof p.turn_id === 'string' && p.turn_id) {
        currentTurnId = p.turn_id;
        if (!turnStates.has(currentTurnId)) turnStates.set(currentTurnId, 'active');
        if (pendingMatch) {
          matches.push({ turnId: currentTurnId, offset: pendingMatch.offset });
          pendingMatch = null;
        }
      } else if (row?.type === 'turn_context' && typeof p.turn_id === 'string' && p.turn_id) {
        if (!currentTurnId) currentTurnId = p.turn_id;
        if (!turnStates.has(p.turn_id)) turnStates.set(p.turn_id, 'active');
        if (pendingMatch) {
          matches.push({ turnId: p.turn_id, offset: pendingMatch.offset });
          pendingMatch = null;
        }
      } else if (row?.type === 'event_msg' && p.type === 'token_count' && currentTurnId) {
        const r = module.exports.usageFrom(row);
        if (r && (r.quota_bucket === 'ordinary' || r.quota_bucket === 'unknown')) {
          turnReading.set(currentTurnId, r);
        }
      } else if (rec.start >= offset && !claimedOffsets.has(rec.start)) {
        const rowMs = typeof row?.timestamp === 'string' ? Date.parse(row.timestamp) : NaN;
        const timeOk = !requireAfterCreated || (Number.isFinite(createdMs) && Number.isFinite(rowMs) && rowMs > createdMs);
        if (timeOk) {
          const isItemUser = row?.type === 'event_msg' && p.type === 'item_completed' && p.item?.type === 'UserMessage';
          const texts = extractUserTexts(row);
          if (texts.length) {
            if (isItemUser) {
              const itemTurn = typeof p.turn_id === 'string' && p.turn_id ? p.turn_id : null;
              if (itemTurn && turnStates.has(itemTurn) && (!currentTurnId || itemTurn === currentTurnId) && matchesInput(texts, receipt.text)) {
                matches.push({ turnId: itemTurn, offset: rec.start });
              }
            } else if (matchesInput(texts, receipt.text)) {
              if (currentTurnId) matches.push({ turnId: currentTurnId, offset: rec.start });
              else pendingMatch = { offset: rec.start };
            } else if (pendingMatch) {
              pendingMatch = null;
            }
          }
        }
      }
      if (row?.type === 'event_msg' && p.type === 'task_complete') {
        const tid = (typeof p.turn_id === 'string' && p.turn_id) || currentTurnId;
        if (tid) {
          turnStates.set(tid, 'ended');
          turnEndOffset.set(tid, rec.end);
        }
        if (tid === currentTurnId || !p.turn_id) currentTurnId = null;
        pendingMatch = null;
      } else if (row?.type === 'event_msg' && p.type === 'turn_aborted') {
        const tid = (typeof p.turn_id === 'string' && p.turn_id) || currentTurnId;
        if (tid) {
          turnStates.set(tid, 'ended');
          turnAborted.add(tid);
          turnEndOffset.set(tid, rec.end);
        }
        if (tid === currentTurnId || !p.turn_id) currentTurnId = null;
        pendingMatch = null;
      }
    }
    const uniqueTurns = [...new Set(matches.map(m => m.turnId))];
    if (uniqueTurns.length !== 1) return { disposition: 'pending' };
    const matchedTurnId = uniqueTurns[0];
    const matchedOffset = matches.find(m => m.turnId === matchedTurnId).offset;
    const turnState = turnStates.get(matchedTurnId) || 'active';
    const aborted = turnAborted.has(matchedTurnId);
    const intendedTurnId = receipt.intended_turn_id || receipt.turn_id || null;
    const sameTurn = Boolean(intendedTurnId && matchedTurnId === intendedTurnId);
    return {
      disposition: 'accepted',
      turn_id: matchedTurnId,
      turn_state: turnState,
      ...(sameTurn ? { same_turn: true } : {}),
      ...(aborted ? { aborted: true, interrupted: true } : {}),
      transcript_record: { file, dev: stat.dev, ino: stat.ino, offset: matchedOffset, turn_id: matchedTurnId },
      ...(turnState === 'ended' && turnReading.has(matchedTurnId) ? { reading: turnReading.get(matchedTurnId) } : {}),
      ...(turnState === 'ended' && turnEndOffset.has(matchedTurnId) ? { usage_offset: turnEndOffset.get(matchedTurnId) } : {}),
    };
  },
  async leadInputTurn(session, pane, state) {
    const targetTurnId = state?.turn_id || state?.active_turn_id || null;
    const boundary = state?.boundary || null;
    const file = boundary?.file || state?.file || session?.source_transcript || null;
    if (!file || !session?.codex_thread_id) return { turn_id: targetTurnId, turn_state: 'unknown' };
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat || !stat.isFile()) return { turn_id: targetTurnId, turn_state: 'unknown' };
    if (Number.isInteger(boundary?.dev) && stat.dev !== boundary.dev) return { turn_id: targetTurnId, turn_state: 'unknown' };
    if (Number.isInteger(boundary?.ino) && stat.ino !== boundary.ino) return { turn_id: targetTurnId, turn_state: 'unknown' };
    const { records } = await scanRollout(file);
    let activeTurnId = null;
    let lastEndedTurnId = null;
    const endedTurns = new Map();
    const turnReading = new Map();
    for (const rec of records) {
      const row = rec.row, p = row?.payload || {};
      if (row?.type === 'event_msg' && p.type === 'task_started' && typeof p.turn_id === 'string' && p.turn_id) {
        activeTurnId = p.turn_id;
      } else if (row?.type === 'turn_context' && typeof p.turn_id === 'string' && p.turn_id) {
        if (!activeTurnId) activeTurnId = p.turn_id;
      } else if (row?.type === 'event_msg' && p.type === 'token_count' && activeTurnId) {
        const r = module.exports.usageFrom(row);
        if (r && (r.quota_bucket === 'ordinary' || r.quota_bucket === 'unknown')) turnReading.set(activeTurnId, r);
      } else if (row?.type === 'event_msg' && (p.type === 'task_complete' || p.type === 'turn_aborted')) {
        const tid = (typeof p.turn_id === 'string' && p.turn_id) || activeTurnId;
        if (tid) {
          endedTurns.set(tid, {
            aborted: p.type === 'turn_aborted',
            reading: turnReading.get(tid) || null,
            offset: rec.end,
          });
          lastEndedTurnId = tid;
        }
        if (tid === activeTurnId || !p.turn_id) activeTurnId = null;
      }
    }
    const formatEnded = (tid, info) => ({
      turn_id: tid,
      turn_state: 'ended',
      ...(info.aborted ? { aborted: true, interrupted: true } : {}),
      ...(info.reading ? { reading: info.reading } : {}),
      ...(info.offset !== undefined ? { usage_offset: info.offset } : {}),
    });
    if (targetTurnId) {
      if (endedTurns.has(targetTurnId)) return formatEnded(targetTurnId, endedTurns.get(targetTurnId));
      if (activeTurnId === targetTurnId) return { turn_id: targetTurnId, turn_state: 'active' };
      return { turn_id: targetTurnId, turn_state: 'unknown' };
    }
    if (activeTurnId) return { turn_id: activeTurnId, turn_state: 'active' };
    if (lastEndedTurnId) return formatEnded(lastEndedTurnId, endedTurns.get(lastEndedTurnId));
    return { turn_id: null, turn_state: 'unknown' };
  },
  async leadInputCompletion(session, event, state, pane) {
    const eventThreadId = event?.['thread-id'] || event?.thread_id || null;
    if (session?.codex_thread_id && eventThreadId && eventThreadId !== session.codex_thread_id) {
      return { turn_id: null, disposition: 'pending', reason: 'thread_mismatch' };
    }
    const eventTurnId = event?.['turn-id'] || event?.turn_id || event?.provider_turn_id || state?.turn_id || null;
    const boundary = state?.boundary || null;
    const file = boundary?.file || state?.file || session?.source_transcript || null;
    if (!file || !session?.codex_thread_id) {
      return { turn_id: eventTurnId, disposition: 'pending', reason: 'missing_transcript' };
    }
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat || !stat.isFile()) return { turn_id: eventTurnId, disposition: 'pending', reason: 'file_mismatch' };
    if (Number.isInteger(boundary?.dev) && stat.dev !== boundary.dev) return { turn_id: eventTurnId, disposition: 'pending', reason: 'file_mismatch' };
    if (Number.isInteger(boundary?.ino) && stat.ino !== boundary.ino) return { turn_id: eventTurnId, disposition: 'pending', reason: 'file_mismatch' };
    const { records } = await scanRollout(file);
    let activeTurnId = null;
    const endedTurns = new Map();
    const turnReading = new Map();
    const boundaryOffset = Number.isInteger(boundary?.boundary_offset) ? boundary.boundary_offset : 0;
    const endedAfterBoundary = [];
    for (const rec of records) {
      const row = rec.row, p = row?.payload || {};
      if (row?.type === 'event_msg' && p.type === 'task_started' && typeof p.turn_id === 'string' && p.turn_id) {
        activeTurnId = p.turn_id;
      } else if (row?.type === 'turn_context' && typeof p.turn_id === 'string' && p.turn_id) {
        if (!activeTurnId) activeTurnId = p.turn_id;
      } else if (row?.type === 'event_msg' && p.type === 'token_count' && activeTurnId) {
        const r = module.exports.usageFrom(row);
        if (r && (r.quota_bucket === 'ordinary' || r.quota_bucket === 'unknown')) turnReading.set(activeTurnId, r);
      } else if (row?.type === 'event_msg' && (p.type === 'task_complete' || p.type === 'turn_aborted')) {
        const tid = (typeof p.turn_id === 'string' && p.turn_id) || activeTurnId;
        if (tid) {
          const info = { aborted: p.type === 'turn_aborted', reading: turnReading.get(tid) || null, offset: rec.end };
          endedTurns.set(tid, info);
          if (rec.start >= boundaryOffset) endedAfterBoundary.push(tid);
        }
        if (tid === activeTurnId || !p.turn_id) activeTurnId = null;
      }
    }
    const formatTerminal = (tid, info) => ({
      turn_id: tid,
      disposition: 'terminal',
      ...(info.aborted ? { aborted: true, interrupted: true } : {}),
      ...(info.reading ? { reading: info.reading } : {}),
      ...(info.offset !== undefined ? { usage_offset: info.offset } : {}),
    });
    if (eventTurnId) {
      if (endedTurns.has(eventTurnId)) return formatTerminal(eventTurnId, endedTurns.get(eventTurnId));
      if (activeTurnId === eventTurnId && event?.implicit === true && String(state?.stable_idle_turn_id) === String(eventTurnId) && Object.values(state?.receipts || {}).some(r => r?.disposition === 'accepted' && String(r.turn_id) === String(eventTurnId) && !r.completion && !r.no_completion_due)) return { turn_id: eventTurnId, disposition: 'terminal' };
      if (activeTurnId === eventTurnId) return { turn_id: eventTurnId, disposition: 'pending', reason: 'turn_active' };
      return { turn_id: eventTurnId, disposition: 'pending', reason: 'unconfirmed' };
    }
    const uniqueEnded = [...new Set(endedAfterBoundary)];
    if (uniqueEnded.length === 1 && !activeTurnId) {
      const onlyId = uniqueEnded[0];
      return formatTerminal(onlyId, endedTurns.get(onlyId));
    }
    return { turn_id: null, disposition: 'pending', reason: 'missing_turn_id' };
  },
  ...require('./stop-evidence').createStopEvidence({ usual, extractModelEvidence }),
  ...createManagedTurnHelpers({
    usageFrom: source => module.exports.usageFrom(source),
  }),
};

Object.assign(module.exports, require('../message-start-evidence').createWatch(module.exports, (row, text) => matchesInput(extractUserTexts(row), text)));
