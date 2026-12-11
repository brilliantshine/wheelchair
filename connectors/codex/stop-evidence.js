'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { limitedUntil } = require('../../machine/lib/limits');

const BUDGET = 256 * 1024, MAX_ROW = 4 * 1024 * 1024, DISCOVERY = 512;
// Compare bytes at the saved boundary before skipping any history.
function boundaryBytes(fd, offset) {
  const bytes = Buffer.alloc(Math.min(offset, 256));
  const n = fs.readSync(fd, bytes, 0, bytes.length, offset - bytes.length);
  return n === bytes.length ? bytes.toString('base64') : null;
}
function id(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : value;
}
function structuredStopObservation(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.hook_event_name != null && raw.hook_event_name !== 'Stop') return null;
  const session_id = id(raw.session_id), turn_id = id(raw.turn_id);
  if (!session_id || !turn_id || (raw.transcript_path != null && (typeof raw.transcript_path !== 'string' || !path.isAbsolute(raw.transcript_path) || raw.transcript_path.includes('\0')))) return null;
  return { session_id, turn_id, ...(raw.transcript_path ? { transcript_path: raw.transcript_path } : {}) };
}
function terminalError(value) {
  if (!value) return null;
  const message = typeof value === 'string' ? value : value.message;
  return typeof message === 'string' && message.trim() ? message.trim().slice(0, 2000) : 'Codex reported a terminal error.';
}
function inside(root, file) { const rel = path.relative(root, file); return rel && !rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel); }
function discover(root, session, state) {
  const queue = state.dirs || [{ dir: root, depth: 0, skip: 0 }];
  let remaining = DISCOVERY;
  while (queue.length && remaining > 0) {
    const item = queue[0]; let dir;
    try { dir = fs.opendirSync(item.dir); } catch { queue.shift(); continue; }
    try {
      let entry, index = 0;
      while ((entry = dir.readSync())) {
        if (index++ < item.skip) continue;
        if (!remaining--) break;
        state.visits = (state.visits || 0) + 1;
        item.skip++;
        const file = path.join(item.dir, entry.name);
        if (entry.isDirectory() && item.depth < 3 && /^\d{2,4}$/.test(entry.name)) queue.push({ dir: file, depth: item.depth + 1, skip: 0 });
        if (entry.isFile() && entry.name.endsWith(`-${session}.jsonl`)) return { file };
      }
      if (!entry) queue.shift();
    } finally { dir.closeSync(); }
  }
  state.dirs = queue.length ? queue : null;
  return { pending: true };
}
function texts(row) {
  const p = row?.payload;
  if (row?.type === 'event_msg' && p?.type === 'user_message' && typeof p.message === 'string') return [p.message];
  const item = p?.type === 'item_completed' && p.item?.type === 'UserMessage' ? p.item : row?.type === 'response_item' && p?.type === 'message' && p.role === 'user' ? p : null;
  if (!item) return [];
  return typeof item.content === 'string' ? [item.content] : Array.isArray(item.content) ? item.content.map(x => typeof x === 'string' ? x : x?.text).filter(x => typeof x === 'string') : [];
}
function reading(row, observed) {
  const l = row?.payload?.rate_limits;
  if (!l || typeof l !== 'object') return null;
  const name = typeof l.limit_name === 'string' ? l.limit_name.trim() : '';
  const key = typeof l.limit_id === 'string' ? l.limit_id.trim() : '';
  const bucket = key === 'codex' ? 'ordinary' : /reserve/i.test(key) || /reserve/i.test(name) || key === 'base_model_inference' ? 'reserve' : 'unknown';
  const rowTime = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : NaN;
  const at = Number.isFinite(rowTime) ? new Date(rowTime).toISOString() : observed;
  const out = { at, five_hour: null, week: null, quota_bucket: bucket };
  for (const w of [l.primary, l.secondary]) {
    if (!w || !Number.isFinite(w.used_percent)) continue;
    const reset = w.resets_at == null ? new Date(NaN) : typeof w.resets_at === 'number' ? new Date(w.resets_at * 1000) : new Date(w.resets_at);
    const value = { used: w.used_percent, resets_at: Number.isFinite(reset.getTime()) ? reset.toISOString() : null };
    if (w.window_minutes === 300) out.five_hour = value;
    if (w.window_minutes === 10080) out.week = value;
  }
  if (l.plan_type) out.plan_type = l.plan_type;
  return { out, named: !!(key || name), reached: l.rate_limit_reached_type === 'rate_limit_reached' };
}
function selectQuota(state) {
  const selected = state.ordinary || (!state.named && state.bucketless?.reached ? state.bucketless : null);
  if (!selected) return {};
  const r = selected.out, time = Date.parse(r.at);
  const exhausted = [r.five_hour, r.week].filter(w => w && w.used >= 100 && Date.parse(w.resets_at) > time);
  const limited = selected.reached || (r.quota_bucket === 'ordinary' && exhausted.length > 0);
  if (limited) {
    r.reached = true;
    r.limited_until = exhausted.length ? new Date(Math.max(...exhausted.map(w => Date.parse(w.resets_at)))).toISOString() : limitedUntil(r, r.at);
  }
  return { reading: r, limited, explicit: selected.reached };
}
function createStopEvidence({ usual, extractModelEvidence }) {
  const checkpoints = new WeakMap();
  async function verifyStructuredStop(pane, observation, cursor, session) {
    const obs = structuredStopObservation(observation);
    if (!obs || !pane || (pane.codex_thread_id && id(pane.codex_thread_id) !== obs.session_id)) return { status: 'discard' };
    if (cursor && observation.observed_at && observation.observed_at !== cursor.observed_at) return { status: 'discard' };
    const observed = cursor?.observed_at || observation.observed_at || new Date().toISOString();
    if (!Number.isFinite(Date.parse(observed))) return { status: 'discard' };
    const identity = JSON.stringify([obs.session_id, obs.turn_id, pane.account_dir || usual(), pane.worktree, pane.codex_thread_id || null, pane.source_transcript || null, pane.pane_baseline || null, pane.startup_role_marker || null]);
    if (cursor && cursor.identity !== identity) return { status: 'discard' };
    const state = cursor || { identity, observed_at: observed, offset: 0, partial: '', records: [], named: false };
    const modelFlag = Array.isArray(pane.command) && pane.command[0] === 'codex' ? pane.command.indexOf('-m') : -1;
    const assigned = pane.model || (modelFlag >= 0 ? pane.command[modelFlag + 1] : null);
    const scope = JSON.stringify([obs.session_id, pane.account, pane.pane_generation, pane.account_dir || usual(), pane.worktree, pane.pane_baseline, assigned]);
    let root;
    try { root = fs.realpathSync(path.join(pane.account_dir || usual(), 'sessions')); } catch { return { status: 'pending', cursor: state }; }
    let candidate = pane.source_transcript || obs.transcript_path || state.file;
    if (pane.source_transcript && obs.transcript_path && path.resolve(obs.transcript_path) !== path.resolve(pane.source_transcript)) return { status: 'discard' };
    if (!candidate) {
      const found = discover(root, obs.session_id, state);
      if (!found.file) return { status: 'pending', cursor: state };
      candidate = found.file;
    }
    let file, fd;
    try {
      file = fs.realpathSync(candidate);
      if (!inside(root, file) || !path.basename(file).endsWith(`-${obs.session_id}.jsonl`)) return { status: 'discard' };
      fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      const st = fs.fstatSync(fd), ls = fs.statSync(file);
      if (!st.isFile() || st.dev !== ls.dev || st.ino !== ls.ino) return { status: 'discard' };
      const changed = st.size < state.offset || (state.file && (file !== state.file || st.dev !== state.dev || st.ino !== state.ino));
      if (state.checkpoint && (changed || boundaryBytes(fd, state.checkpoint.offset) !== state.checkpoint.boundary)) {
        return verifyStructuredStop(pane, observation, null);
      }
      if (changed) return { status: 'discard' };
      Object.assign(state, { file, dev: st.dev, ino: st.ino });
      let checkpoint = checkpoints.get(session);
      if (checkpoint && (checkpoint.scope !== scope || checkpoint.file !== file || checkpoint.dev !== st.dev
          || checkpoint.ino !== st.ino || st.size < checkpoint.offset
          || boundaryBytes(fd, checkpoint.offset) !== checkpoint.boundary)) {
        checkpoints.delete(session);
        checkpoint = undefined;
      }
      if (!cursor && pane.codex_thread_id && checkpoint && checkpoint.turnId !== obs.turn_id) {
        state.offset = checkpoint.offset;
        state.meta = true;
        state.records = checkpoint.modelContext ? [checkpoint.modelContext] : [];
        state.checkpoint = { offset: checkpoint.offset, boundary: checkpoint.boundary };
      }
      const buf = Buffer.alloc(Math.min(BUDGET, st.size - state.offset));
      const n = fs.readSync(fd, buf, 0, buf.length, state.offset); state.offset += n;
      const data = Buffer.concat([Buffer.from(state.partial, 'base64'), buf.subarray(0, n)]); let start = 0, nl;
      while ((nl = data.indexOf(10, start)) >= 0) {
        if (nl - start > MAX_ROW) return { status: 'discard' };
        const end = state.offset - data.length + nl + 1;
        let row; try { row = JSON.parse(data.subarray(start, nl).toString('utf8')); } catch { return { status: 'discard' }; }
        const rowStart = state.offset - data.length + start; start = nl + 1;
        const p = row?.payload || {};
        if (rowStart === 0) {
          if (row.type !== 'session_meta' || id(p.id || p.session_id) !== obs.session_id || !pane.worktree || p.cwd !== pane.worktree) return { status: 'discard' };
          state.meta = true;
        }
        const baseline = typeof pane.pane_baseline === 'number' ? pane.pane_baseline : pane.pane_baseline?.offset || 0;
        if (rowStart >= baseline && !pane.codex_thread_id && typeof pane.startup_role_marker === 'string' && pane.startup_role_marker && state.active
          && texts(row).some(text => text.startsWith(pane.startup_role_marker))) {
          state.startup_turn_id ||= state.active;
        }
        if (row.type === 'turn_context') {
          const tid = id(p.turn_id);
          if (tid) { state.latest = tid; state.active = tid; }
          if (typeof p.model === 'string' && !state.terminal) {
            if ((rowStart >= baseline && tid === obs.turn_id) || (assigned && p.model === assigned)) {
              if (tid === obs.turn_id) state.records = state.records.filter(rec => id(rec.row.payload.turn_id) !== tid);
              else state.records = state.records.filter(rec => id(rec.row.payload.turn_id) === obs.turn_id);
              state.records.push({ row, start: rowStart, end });
            }
          }
        }
        if (row.type !== 'event_msg') continue;
        const tid = id(p.turn_id);
        if (p.type === 'task_started' && tid) {
          state.active = tid;
          state.latest = tid;
          if (tid === obs.turn_id) state.sawTurnStart = true;
        }
        if (state.active === obs.turn_id && rowStart >= baseline && p.type === 'token_count') {
          const r = reading(row, observed);
          if (r) { if (r.named) state.named = true; if (r.out.quota_bucket === 'ordinary') state.ordinary = r; else if (!r.named) state.bucketless = r; }
        }
        if (rowStart >= baseline && tid === obs.turn_id && ['task_complete', 'turn_aborted'].includes(p.type)) {
          state.terminal = { type: p.type, answer: typeof p.last_agent_message === 'string' ? p.last_agent_message : null, error: terminalError(p.error), end };
        }
        if (tid && tid === state.active && ['task_complete', 'turn_aborted'].includes(p.type)) state.active = null;
      }
      const tail = data.subarray(start); if (tail.length > MAX_ROW) return { status: 'discard' };
      state.partial = tail.toString('base64');
      if (state.offset < st.size || tail.length) return { status: 'pending', cursor: state };
      // A delayed Stop can refer to a turn that started before the checkpoint.
      if (state.checkpoint && !state.sawTurnStart) {
        return verifyStructuredStop(pane, observation, null);
      }
      if (!state.meta || (!pane.codex_thread_id && !state.startup_turn_id && !state.startup)) return { status: 'discard' };
      if (!pane.codex_thread_id && state.startup_turn_id && state.startup_turn_id !== obs.turn_id) return { status: 'pending', cursor: state };
      if (!state.terminal) return { status: 'pending', cursor: state };
      const quota = selectQuota(state), t = state.terminal;
      const outcome = t.error ? (quota.limited ? 'limited' : 'failure') : t.type === 'turn_aborted' ? (quota.limited ? 'limited' : 'interrupted') : !t.answer && quota.explicit ? 'limited' : 'success';
      const model = extractModelEvidence(state.records, pane, { turn_id: obs.turn_id }, 0);
      if (session && state.latest === obs.turn_id && state.sawTurnStart && (!checkpoint || checkpoint.offset < t.end)) {
        const boundary = boundaryBytes(fd, t.end);
        if (boundary) checkpoints.set(session, {
          scope, file, dev: st.dev, ino: st.ino, turnId: obs.turn_id, offset: t.end, boundary,
          modelContext: state.records.findLast(rec => rec.row.payload.model === assigned),
        });
      }
      return { status: 'terminal', file, dev: st.dev, ino: st.ino, turn_id: obs.turn_id, session_id: obs.session_id, terminal_offset: t.end, latest_turn_id: state.latest || obs.turn_id, outcome, answer: outcome === 'success' ? t.answer : null, observed_at: observed, ...(t.error ? { error: t.error } : {}), ...(quota.reading ? { reading: quota.reading } : {}), ...(quota.limited && outcome !== 'success' ? { quota_interrupted: true } : {}), ...(model ? { model_evidence: model } : {}) };
    } catch (err) { return { status: err.code === 'ENOENT' ? 'pending' : 'discard', ...(err.code === 'ENOENT' ? { cursor: state } : {}) }; }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  }
  return { structuredStopObservation, verifyStructuredStop };
}
module.exports = { createStopEvidence, structuredStopObservation };
