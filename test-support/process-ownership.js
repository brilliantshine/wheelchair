'use strict';

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const procAvailable = fs.existsSync('/proc/self/stat');
const sleeper = new Int32Array(new SharedArrayBuffer(4));
const ANCHOR_PROC_SCRIPT = 'trap "" TERM; printf "%s\\n" "$$" > "$1"; exec /bin/sleep "$2"';
// The internal shells must reach the ownership gate before running any caller code.
// macOS sh is Bash and can otherwise read a startup file from the command's environment.
const ANCHOR_GATE_PREFIX = `anchor_file="$1"; gate_file="$2"; anchor_secs="$3"; shift 3; /bin/sh -p -c '${ANCHOR_PROC_SCRIPT}' _ "$anchor_file" "$anchor_secs" </dev/null >/dev/null 2>&1 & anchor_pid=$!; i=0; while [ ! -f "$gate_file" ]; do i=$((i+1)); if [ "$i" -ge 270 ]; then kill -9 "$anchor_pid" 2>/dev/null || true; exit 1; fi; if [ "$i" -lt 20 ]; then /bin/sleep 0.001; else /bin/sleep 0.02; fi; done; /bin/rm -f "$gate_file" 2>/dev/null || true`;
const ANCHOR_GATE_SCRIPT = `${ANCHOR_GATE_PREFIX}; exec "$@"`;
const ANCHOR_GATE_ARGV0_SCRIPT = `${ANCHOR_GATE_PREFIX}; exec /bin/bash -p -c 'a0="$1"; cmd="$2"; shift 2; exec -a "$a0" -- "$cmd" "$@"' _ "$@"`;

function isZombieState(state) {
  return typeof state === 'string' && state.startsWith('Z');
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error && error.code === 'EPERM';
  }
}

function isGroupAlive(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 0) return false;
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    return error && error.code === 'EPERM';
  }
}

function parseProcStat(pid) {
  try {
    const value = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rparen = value.lastIndexOf(')');
    if (rparen === -1) return null;
    const fields = value.slice(rparen + 1).trim().split(/\s+/);
    if (fields.length < 20) return null;
    const state = fields[0];
    const ppid = Number(fields[1]);
    const pgid = Number(fields[2]);
    const sid = Number(fields[3]);
    const start = fields[19] || null;
    if (!start || !/^\d+$/.test(start)) return null;
    return { pid, ppid, pgid, sid, state, start, startMs: null };
  } catch {
    return null;
  }
}

function parsePsLine(line) {
  const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+?)\s*$/);
  if (!match) return null;
  const pid = Number(match[1]);
  const ppid = Number(match[2]);
  const pgid = Number(match[3]);
  const sid = match[4];
  const state = match[5];
  const lstart = match[6].trim();
  const ms = Date.parse(lstart);
  if (!Number.isFinite(ms)) return null;
  return { pid, ppid, pgid, sid, state, start: String(ms), startMs: ms };
}

function runPs(args) {
  try {
    return execFileSync('ps', args, {
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'C' },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    });
  } catch {
    return '';
  }
}

function getProcessInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (procAvailable) return parseProcStat(pid);
  const out = runPs(['-p', String(pid), '-o', 'pid=,ppid=,pgid=,sess=,state=,lstart=']);
  for (const line of out.split(/\r?\n/)) {
    const parsed = parsePsLine(line);
    if (parsed && parsed.pid === pid) return parsed;
  }
  return null;
}

function listProcessGroup(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 0) return [];
  const members = [];
  if (procAvailable) {
    let entries;
    try {
      entries = fs.readdirSync('/proc');
    } catch {
      return [];
    }
    for (const name of entries) {
      if (!/^\d+$/.test(name)) continue;
      const info = parseProcStat(Number(name));
      if (info && info.pgid === pgid && !isZombieState(info.state) && info.state !== 'X') {
        members.push(info);
      }
    }
    return members;
  }
  const out = runPs(['-ax', '-o', 'pid=,ppid=,pgid=,sess=,state=,lstart=']);
  for (const line of out.split(/\r?\n/)) {
    const parsed = parsePsLine(line);
    if (parsed && parsed.pgid === pgid && !isZombieState(parsed.state)) {
      members.push(parsed);
    }
  }
  return members;
}

function isStopped(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  const info = getProcessInfo(pid);
  if (info) return isZombieState(info.state) || info.state === 'X';
  return !isAlive(pid);
}

function isGroupStopped(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 0) return true;
  if (!isGroupAlive(pgid)) return true;
  return listProcessGroup(pgid).length === 0;
}

function hasEnvMarker(pid, key, value) {
  if (!procAvailable || !key || !value) return false;
  try {
    const raw = fs.readFileSync(`/proc/${pid}/environ`, 'utf8');
    const needle = `${key}=${value}`;
    return raw.split('\0').includes(needle);
  } catch {
    return false;
  }
}

function captureAnchorIdentity(anchorPid, expectedPgid, expectedSid = null) {
  if (!Number.isInteger(anchorPid) || anchorPid <= 0) return null;
  const info = getProcessInfo(anchorPid);
  if (!info || isZombieState(info.state) || info.state === 'X') return null;
  if (Number.isInteger(expectedPgid) && expectedPgid > 0 && info.pgid !== expectedPgid) return null;
  if (expectedSid != null && expectedSid !== '' && String(info.sid) !== String(expectedSid)) return null;
  return {
    pid: info.pid,
    pgid: info.pgid,
    sid: info.sid,
    start: info.start,
    startMs: info.startMs,
    isAnchor: true,
  };
}

function captureIdentity(pid, { group = false, launchId = null, anchor = null } = {}) {
  const info = getProcessInfo(pid);
  if (!info || isZombieState(info.state) || info.state === 'X') return null;
  const pgid = group ? pid : info.pgid;
  let members;
  if (group) {
    // The gate holds the payload until its anchor has been verified and recorded.
    // A verified live anchor already proves membership without a process-table scan.
    const observed = anchor ? [anchor] : listProcessGroup(pgid);
    members = observed.filter(m => m.pid !== pid)
      .map(m => ({ pid: m.pid, start: m.start, startMs: m.startMs, sid: m.sid }));
  }
  return {
    pid,
    pgid,
    sid: info.sid,
    start: info.start,
    startMs: info.startMs,
    group: Boolean(group),
    members,
    anchor: group && anchor ? anchor : undefined,
    launchId: launchId || undefined,
    capturedAt: Date.now(),
  };
}

function parseSavedStart(start) {
  if (typeof start !== 'string' || !start) return null;
  if (procAvailable) {
    if (!/^[1-9]\d*$/.test(start)) return null;
    try {
      return BigInt(start);
    } catch {
      return null;
    }
  }
  if (/^\d+$/.test(start)) {
    const ms = Number(start);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  const ms = Date.parse(start);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function verifyIdentity(record) {
  if (!record || !Number.isInteger(record.pid) || record.pid <= 0) return false;
  if (record.start == null || record.start === '') return false;
  const savedStart = String(record.start);
  const pgid = Number.isInteger(record.pgid) && record.pgid > 0 ? record.pgid : record.pid;
  const info = getProcessInfo(record.pid);
  if (info && !isZombieState(info.state) && info.state !== 'X') {
    if (info.start !== savedStart) return false;
    if (record.group && info.pgid !== pgid) return false;
    if (record.sid != null && record.sid !== '' && String(info.sid) !== String(record.sid)) return false;
    return true;
  }
  if (!record.group) return false;
  const parsedSaved = parseSavedStart(savedStart);
  if (parsedSaved === null) return false;
  const hasSavedMembers = Array.isArray(record.members) && record.members.length > 0;
  const hasLaunchMarker = typeof record.launchId === 'string' && record.launchId.length > 0;
  if (!hasSavedMembers && !hasLaunchMarker) return false;
  if (!isGroupAlive(pgid)) return false;
  const members = listProcessGroup(pgid);
  if (members.length === 0) return false;
  const hasSessionId = record.sid != null && record.sid !== '';
  const anchoredMatch = hasSavedMembers && record.members.some(savedMember =>
    savedMember &&
    Number.isInteger(savedMember.pid) &&
    savedMember.start != null &&
    members.some(live =>
      live.pid === savedMember.pid &&
      String(live.start) === String(savedMember.start) &&
      (!hasSessionId || String(live.sid) === String(record.sid))
    )
  );
  const markerMatch = hasLaunchMarker && members.some(live =>
    (!hasSessionId || String(live.sid) === String(record.sid)) &&
    hasEnvMarker(live.pid, 'WHEELCHAIR_SUPERVISED_LAUNCH_ID', record.launchId)
  );
  if (!anchoredMatch && !markerMatch) return false;
  if (procAvailable) {
    for (const member of members) {
      const memberStart = parseSavedStart(member.start);
      if (memberStart === null || memberStart < parsedSaved) return false;
    }
    return true;
  }
  for (const member of members) {
    if (member.startMs == null || member.startMs < parsedSaved) return false;
  }
  return true;
}

function signalVerified(record, signal = 'SIGKILL') {
  if (!verifyIdentity(record)) return false;
  const target = record.group ? -(record.pgid || record.pid) : record.pid;
  try {
    process.kill(target, signal);
    return true;
  } catch {
    return false;
  }
}

function sleepSync(ms) {
  if (ms <= 0) return;
  Atomics.wait(sleeper, 0, 0, ms);
}

function isTargetStopped(target) {
  if (typeof target === 'number') return isStopped(target);
  if (!target || !Number.isInteger(target.pid)) return true;
  if (target.group) return isGroupStopped(target.pgid || target.pid);
  return isStopped(target.pid);
}

function isTargetGracefullyStopped(target) {
  if (isTargetStopped(target)) return true;
  return Boolean(target && typeof target === 'object' && target.group && isOnlyAnchorAlive(target));
}

function waitStoppedSync(targets, timeoutMs = 2000, { allowAnchorOnly = false } = {}) {
  const check = allowAnchorOnly ? isTargetGracefullyStopped : isTargetStopped;
  const deadline = Date.now() + timeoutMs;
  while (targets.some(target => !check(target))) {
    if (Date.now() >= deadline) return false;
    sleepSync(15);
  }
  return true;
}

async function waitStoppedAsync(targets, timeoutMs = 2000, { allowAnchorOnly = false } = {}) {
  const check = allowAnchorOnly ? isTargetGracefullyStopped : isTargetStopped;
  const deadline = Date.now() + timeoutMs;
  while (targets.some(target => !check(target))) {
    if (Date.now() >= deadline) return false;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return true;
}

function snapshotGroupMembers(record) {
  if (!record || !record.group || !verifyIdentity(record)) return record;
  const pgid = Number.isInteger(record.pgid) && record.pgid > 0 ? record.pgid : record.pid;
  const parsedSaved = parseSavedStart(String(record.start));
  if (parsedSaved === null) return record;
  const hasSessionId = record.sid != null && record.sid !== '';
  const live = listProcessGroup(pgid).filter(m => {
    if (m.pid === record.pid) return false;
    if (hasSessionId && String(m.sid) !== String(record.sid)) return false;
    if (procAvailable) {
      const memberStart = parseSavedStart(m.start);
      return memberStart !== null && memberStart >= parsedSaved;
    }
    return m.startMs != null && m.startMs >= parsedSaved;
  });
  const existing = Array.isArray(record.members) ? record.members : [];
  const seen = new Set(existing.map(m => `${m.pid}:${m.start}`));
  const merged = [...existing];
  for (const m of live) {
    const key = `${m.pid}:${m.start}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push({ pid: m.pid, start: m.start, startMs: m.startMs, sid: m.sid });
    }
  }
  record.members = merged;
  return record;
}

function isOnlyAnchorAlive(record) {
  if (!record || !record.group || !record.anchor || !Number.isInteger(record.anchor.pid)) return false;
  const pgid = Number.isInteger(record.pgid) && record.pgid > 0 ? record.pgid : record.pid;
  if (!isGroupAlive(pgid)) return false;
  const members = listProcessGroup(pgid);
  return members.length > 0 && members.every(m =>
    m.pid === record.anchor.pid &&
    (record.anchor.start == null || String(m.start) === String(record.anchor.start))
  );
}

function stopAnchor(record) {
  if (!record || !record.anchor || !Number.isInteger(record.anchor.pid)) return true;
  if (!verifyIdentity({ ...record.anchor, group: false })) return isStopped(record.anchor.pid);
  try {
    process.kill(record.anchor.pid, 'SIGKILL');
  } catch {}
  return waitStoppedSync([record.anchor.pid], 500);
}

function buildAnchoredSpawn(command, args, { gateFile, anchorFile, anchorSecs = 300, shell = false, argv0 = undefined } = {}) {
  const argList = Array.isArray(args) ? args : [];
  const targetArgs = shell
    ? [typeof shell === 'string' ? shell : '/bin/sh', '-c', argList.length ? `${command} ${argList.join(' ')}` : String(command)]
    : [command, ...argList];
  if (typeof argv0 === 'string') {
    return {
      command: '/bin/sh',
      args: ['-p', '-c', ANCHOR_GATE_ARGV0_SCRIPT, '_', anchorFile, gateFile, String(anchorSecs), argv0, ...targetArgs],
    };
  }
  return {
    command: '/bin/sh',
    args: ['-p', '-c', ANCHOR_GATE_SCRIPT, '_', anchorFile, gateFile, String(anchorSecs), ...targetArgs],
  };
}

function readAnchorPid(anchorFile) {
  try {
    const raw = fs.readFileSync(anchorFile, 'utf8');
    if (!/^[1-9]\d*\n$/.test(raw)) return null;
    const pid = Number(raw.trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function releaseGate(gateFile) {
  if (!gateFile) return;
  try { fs.writeFileSync(gateFile, '1'); } catch {}
}

function cleanupGateFile(filePath) {
  if (!filePath) return;
  try { fs.unlinkSync(filePath); } catch {}
}

function buildAnchoredIdentity(leaderPid, anchorPid, anchorFile, launchId) {
  cleanupGateFile(anchorFile);
  if (!anchorPid) return null;
  const leaderInfo = getProcessInfo(leaderPid);
  if (!leaderInfo || isZombieState(leaderInfo.state) || leaderInfo.state === 'X') return null;
  const anchor = captureAnchorIdentity(anchorPid, leaderPid, leaderInfo.sid);
  if (!anchor) return null;
  const record = captureIdentity(leaderPid, { group: true, launchId, anchor });
  if (!record || !record.anchor || !verifyIdentity(record)) return null;
  return record;
}

function acquireAnchoredGroupSync(leaderPid, anchorFile, { launchId = null, timeoutMs = 2000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let anchorPid = null;
  while (Date.now() < deadline) {
    anchorPid = readAnchorPid(anchorFile);
    if (anchorPid) break;
    if (isStopped(leaderPid)) break;
    sleepSync(1);
  }
  return buildAnchoredIdentity(leaderPid, anchorPid, anchorFile, launchId);
}

async function acquireAnchoredGroupAsync(leaderPid, anchorFile, { launchId = null, timeoutMs = 2000, isCancelled = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let anchorPid = null;
  while (Date.now() < deadline) {
    if (isCancelled && isCancelled()) break;
    anchorPid = readAnchorPid(anchorFile);
    if (anchorPid) break;
    if (isStopped(leaderPid)) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return buildAnchoredIdentity(leaderPid, anchorPid, anchorFile, launchId);
}

module.exports = {
  ANCHOR_PROC_SCRIPT,
  procAvailable,
  isZombieState,
  isAlive,
  isGroupAlive,
  getProcessInfo,
  listProcessGroup,
  isStopped,
  isGroupStopped,
  captureAnchorIdentity,
  captureIdentity,
  snapshotGroupMembers,
  isOnlyAnchorAlive,
  stopAnchor,
  verifyIdentity,
  signalVerified,
  sleepSync,
  waitStoppedSync,
  waitStoppedAsync,
  buildAnchoredSpawn,
  releaseGate,
  acquireAnchoredGroupSync,
  acquireAnchoredGroupAsync,
};
