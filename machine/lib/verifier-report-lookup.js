'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');

const RETRY_MS = 60_000;
const RETAIN_MS = 24 * 60 * 60 * 1000;
const BACKGROUND_INTERVAL_MS = 30_000;
const absent = () => ({ state: 'unresolved', reason: 'No exact original completion is recorded.' });
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const ids = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);

function verifierReportBinding(session) {
  const build = session?.comparison_build;
  const report = session?.comparison_report;
  if (session?.role !== 'verifier' || build?.mode !== 'comparison' || !report?.revision
      || ![session.name, session.attempt_id, session.started_by, build.run_id, build.approval_id, report.round_id].every(ids)
      || !Number.isSafeInteger(report.slot) || report.slot < 1 || !Number.isSafeInteger(report.pass) || report.pass < 1) return null;
  return {
    run_id: build.run_id, approval_id: build.approval_id, role: session.role, reporter: session.name,
    attempt_id: session.attempt_id, started_by: session.started_by, revision: structuredClone(report.revision),
    round_id: report.round_id, slot: report.slot, pass: report.pass,
  };
}

async function syncReportDirectory(directory) {
  const handle = await fs.open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

async function writeReportFile(file, body) {
  const directory = path.dirname(file);
  const created = await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const handle = await fs.open(temporary, 'wx', 0o600);
    try { await handle.writeFile(body); await handle.sync(); } finally { await handle.close(); }
    await fs.rename(temporary, file);
    await syncReportDirectory(directory);
    if (created) {
      // Persist new directories as well as the renamed record within them.
      for (let parent = directory; ; parent = path.dirname(parent)) {
        await syncReportDirectory(path.dirname(parent));
        if (parent === created) break;
      }
    }
  } finally { await fs.rm(temporary, { force: true }); }
}

async function readRecord(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function filenames(directory) {
  try { return (await fs.readdir(directory)).filter(name => name.endsWith('.json')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

function sameLaunch(record, session) {
  return record.thread_id === session.thread_id && record.session === session.name
    && record.launch.instance === session.session_instance && record.launch.generation === (session.pane_generation || 1)
    && record.launch.account === session.account && isDeepStrictEqual(record.binding, verifierReportBinding(session));
}

class VerifierReportLookup {
  constructor(service, { adapterFor, now = Date.now }) {
    this.service = service;
    this.root = path.join(service.stateDir, 'verifier-report-lookup');
    this.adapterFor = adapterFor;
    this.now = now;
  }

  directory(threadId, session) {
    return path.join(this.root, digest([threadId, session]));
  }

  file(record) {
    return path.join(this.directory(record.thread_id, record.session),
      `${digest([record.binding.attempt_id, record.launch.instance, record.launch.account, record.launch.generation])}.json`);
  }

  async save(record) {
    await writeReportFile(this.file(record), `${JSON.stringify(record)}\n`);
  }

  // Admission and mutation run under the session's existing hook lock.
  async reserve(session, binding, candidate) {
    const launch = {
      instance: session.session_instance, account: session.account, generation: session.pane_generation || 1,
      pane_id: candidate?.paneId || null,
    };
    const scope = { thread_id: session.thread_id, session: session.name, binding, launch };
    const existing = await readRecord(this.file(scope));
    if (existing && (!sameLaunch(existing, session) || existing.phase !== 'invalid')) return existing;
    if (!candidate || (existing && candidate.eventId === existing.event_id)) return existing;
    const record = {
      ...scope, cli: session.cli, phase: 'reserved', event_id: candidate.eventId, raw_file: candidate.rawFile,
      observed_at: candidate.observedAt, staged_at: candidate.stagedAt, source_id: candidate.sourceId,
      source: candidate.source, retry_until: this.now() + RETRY_MS,
    };
    await this.save(record);
    return record;
  }

  async probe(record) {
    const reader = this.adapterFor(record.cli)?.readOriginalTurn;
    if (!reader || !record.source) return absent();
    const result = await reader({ ...record.source, proof: record.proof, evidence: true });
    const nextSource = result.source ? { ...record.source, ...result.source } : record.source;
    const nextProof = result.proof || record.proof;
    if (!isDeepStrictEqual(record.source, nextSource) || !isDeepStrictEqual(record.proof, nextProof)) {
      record.source = nextSource;
      if (nextProof) record.proof = nextProof;
      await this.save(record);
    }
    return result;
  }

  async prepareExhaustion(record, reason) {
    if (record.notice) return;
    const now = this.now();
    // The observation ID is independent of the completion and stable across a lost receipt.
    const relayId = crypto.randomUUID();
    record.notice = {
      file: `${String(now).padStart(15, '0')}-${relayId}.json`,
      event: {
        type: 'verifier-report-unresolved', thread_id: record.thread_id, session: record.session,
        delivery_id: relayId, report_lookup: { event_id: record.event_id }, binding: record.binding, reason,
        session_instance: record.launch.instance, pane_generation: record.launch.generation,
      },
    };
    record.expires_at = now + RETAIN_MS;
    record.next_probe_at = now + BACKGROUND_INTERVAL_MS;
    record.phase = 'exhausting';
    await this.save(record);
  }

  async finishExhaustion(record, stage) {
    await stage(record.notice.file, record.notice.event);
    record.phase = 'unresolved';
    await this.save(record);
  }

  // T4/T6 consume this private snapshot for exact custody and historical reconciliation.
  // Omitting eventId is permitted only for callers with an independently trusted build binding.
  async find(threadId, binding, eventId = null) {
    if (!ids(threadId) || !ids(binding?.reporter) || (eventId !== null && !ids(eventId))) return null;
    const directory = this.directory(threadId, binding.reporter);
    const records = [];
    for (const name of await filenames(directory)) {
      const record = await readRecord(path.join(directory, name));
      if (record?.thread_id === threadId && record.session === binding.reporter && record.phase !== 'invalid'
          && isDeepStrictEqual(binding, record.binding) && (eventId === null || eventId === record.event_id)) records.push(record);
    }
    return records.length === 1 ? records[0] : null;
  }

  async acknowledge(event) {
    if (event.type !== 'verifier-report-unresolved') return;
    await this.service.withHookLock(event.session, async () => {
      const record = await this.find(event.thread_id, event.binding, event.report_lookup?.event_id);
      if (!record?.notice || record.notice.event.delivery_id !== event.delivery_id || record.notice.acknowledged) return;
      record.notice.acknowledged = true;
      await this.save(record);
    });
  }

  async expire(record) {
    if (record.phase !== 'unresolved' || this.now() < record.expires_at) return false;
    if (record.notice.acknowledged) {
      record.phase = 'expired';
      delete record.source;
      delete record.proof;
      delete record.source_id;
      delete record.raw_file;
      await this.save(record);
    }
    return true;
  }

  // The caller supplies a trusted historical binding and owns its lifecycle checks.
  async reconcile(threadId, binding) {
    const record = await this.find(threadId, binding);
    if (!record) return absent();
    return { ...await this.lookup({ thread_id: threadId, session: record.session, event_id: record.event_id, binding }), event_id: record.event_id };
  }

  async lookup(input) {
    if (!ids(input?.thread_id) || !ids(input?.session) || !ids(input?.event_id)
        || input.binding?.reporter !== input.session) return absent();
    return this.service.withHookLock(input.session, async () => {
      const record = await this.find(input.thread_id, input.binding, input.event_id);
      if (!record) return absent();
      if (this.service.archiveInputClosed(input.thread_id)) return { state: 'unresolved', reason: 'Original source is in Archive custody.' };
      const release = this.service.archiveConfirmed.enterAdmission(input.thread_id);
      try {
        if (record.phase === 'expired' || await this.expire(record)) {
          return { state: 'unresolved', reason: 'Original source recovery expired.' };
        }
        if (record.phase === 'reserved' || record.phase === 'exhausting') {
          return { state: 'pending', reason: 'Original completion is awaiting source proof.' };
        }
        const result = await this.probe(record);
        if (this.service.archiveInputClosed(input.thread_id)) return { state: 'unresolved', reason: 'Original source is in Archive custody.' };
        if (result.state === 'found') return { state: 'found', text: result.text };
        if (record.phase === 'unresolved' && result.state === 'pending') return { state: 'unresolved', reason: record.notice.event.reason };
        return { state: result.state, reason: result.reason };
      } finally { release(); }
    });
  }

  // Tick only exhausted reservations. Proof is kept privately; hub lookup performs the
  // exact read again and decides whether to settle an active or historical report.
  async tick() {
    const now = this.now();
    if (this.ticking || (this.nextSweepAt && now < this.nextSweepAt)) return;
    this.ticking = true;
    this.nextSweepAt = now + BACKGROUND_INTERVAL_MS;
    try {
      const directories = await fs.readdir(this.root).catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const directory of directories) {
        const dir = path.join(this.root, directory);
        for (const file of await filenames(dir)) {
          const snapshot = await readRecord(path.join(dir, file));
          if (snapshot?.phase !== 'unresolved' || this.service.archiveInputClosed(snapshot.thread_id)
              || (snapshot.expires_at > this.now() && (snapshot.next_probe_at > this.now() || snapshot.proof?.digest))) continue;
          await this.service.withHookLock(snapshot.session, async () => {
            const record = await readRecord(path.join(dir, file));
            if (record?.phase !== 'unresolved' || this.service.archiveInputClosed(record.thread_id)) return;
            const release = this.service.archiveConfirmed.enterAdmission(record.thread_id);
            try {
              if (await this.expire(record)) return;
              record.next_probe_at = this.now() + BACKGROUND_INTERVAL_MS;
              await this.save(record);
              await this.probe(record);
            } finally { release(); }
          });
        }
      }
    } finally { this.ticking = false; }
  }
}

module.exports = { VerifierReportLookup, verifierReportBinding, sameLaunch, syncReportDirectory, writeReportFile };
