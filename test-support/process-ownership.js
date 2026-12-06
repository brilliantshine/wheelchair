'use strict';

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const procAvailable = fs.existsSync('/proc/self/stat');
const sleeper = new Int32Array(new SharedArrayBuffer(4));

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

function captureIdentity(pid, { group = false, launchId = null } = {}) {
  const info = getProcessInfo(pid);
  if (!info || isZombieState(info.state) || info.state === 'X') return null;
  const pgid = group ? pid : info.pgid;
  const members = group
    ? listProcessGroup(pgid)
      .filter(m => m.pid !== pid)
      .map(m => ({ pid: m.pid, start: m.start, startMs: m.startMs, sid: m.sid }))
    : undefined;
  return {
    pid,
    pgid,
    sid: info.sid,
    start: info.start,
    startMs: info.startMs,
    group: Boolean(group),
    members,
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

function waitStoppedSync(targets, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (targets.some(target => !isTargetStopped(target))) {
    if (Date.now() >= deadline) return false;
    sleepSync(15);
  }
  return true;
}

async function waitStoppedAsync(targets, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (targets.some(target => !isTargetStopped(target))) {
    if (Date.now() >= deadline) return false;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return true;
}

module.exports = {
  procAvailable,
  isZombieState,
  isAlive,
  isGroupAlive,
  getProcessInfo,
  listProcessGroup,
  isStopped,
  isGroupStopped,
  captureIdentity,
  verifyIdentity,
  signalVerified,
  waitStoppedSync,
  waitStoppedAsync,
};
