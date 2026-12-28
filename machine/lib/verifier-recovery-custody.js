'use strict';

// Private, restart-safe custody for the exact verifier selected by the machine.
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');
const { readCaptures } = require('./upload-scope');
const { openUploadSource } = require('./upload-source');

const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(value)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    const dir = fs.openSync(path.dirname(file), 'r');
    try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
  // eslint-disable-next-line no-unsafe-finally -- Cleanup failure intentionally overrides a pending failure.
  } finally { try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
}
function createVerifierRecoveryCustody(service, { validate, openSource = openUploadSource } = {}) {
  const root = path.join(service.stateDir, 'verifier-recovery-custody');
  const threadDir = thread => path.join(root, hash(thread));
  const keyFor = (binding, session) => hash([binding.reporter, binding.attempt_id, session.session_instance]);
  function saved(thread, binding, session) {
    const key = keyFor(binding, session);
    const file = path.join(threadDir(thread), `${key}.json`);
    let record;
    try { record = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (record && (record.thread_id !== thread || !equal(record.binding, binding)
        || record.session_instance !== session.session_instance || record.started_by_instance !== session.started_by_instance)) {
      throw new Error('recovery custody identity conflict');
    }
    return { record, key, file };
  }
  function pending(thread) {
    try {
      const dir = threadDir(thread);
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.json')) continue;
        const record = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        if (record.thread_id !== thread || record.state !== 'preserved') return true;
      }
      return false;
    } catch (e) { return e.code !== 'ENOENT'; }
  }
  async function preserve(thread, binding) {
    return service.withThreadLock(thread, async () => {
      const session = validate(thread, binding);
      const stored = saved(thread, binding, session);
      const { key, file } = stored;
      let record = stored.record;
      if (!record) {
        record = { thread_id: thread, binding: structuredClone(binding), session_instance: session.session_instance, started_by_instance: session.started_by_instance, state: 'pending', sources: [] };
        write(file, record); // The hold precedes discovery and every source access.
      }
      const exited = session.transport === 'native' ? service.nativeOwners.confirmedVerifierExit(session)
        : service.liveTmux()?.has(session.name) === false;
      const stopRequired = !exited || Boolean(service.startingNames?.has(session.name))
        || session.status !== 'stopped' || session.stopped === false;
      if (stopRequired && !record.stop_required) {
        record.stop_required = true;
        write(file, record);
      }
      const disposition = () => ({
        state: 'preserved', stop_required: record.stop_required === true,
        missing_sources: record.sources.filter(source => source.state === 'missing').length,
      });
      if (record.state === 'preserved') return disposition();
      if (service.uploadRequests?.get(thread)?.size) return { state: 'pending', reason: 'waiting for uploads to finish', stop_required: stopRequired };
      const captures = readCaptures(service.stateDir, session);
      const sources = captures.map(c => ({ kind: 'capture', ...c }));
      if (session.source_transcript) sources.push({ kind: 'transcript', path: session.source_transcript });
      for (const source of sources) {
        if (!record.sources.some(s => s.kind === source.kind && s.path === source.path && s.dev === source.dev && s.ino === source.ino)) record.sources.push({ ...source, state: 'pending' });
      }
      write(file, record);
      const copyDir = path.join(threadDir(thread), key);
      for (const source of record.sources) {
        if (source.state !== 'pending') continue;
        let opened;
        try {
          let stat;
          try { stat = await fsp.lstat(source.path, { bigint: true }); }
          catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') { source.state = 'missing'; write(file, record); continue; } throw e; }
          if (!stat.isFile() || await fsp.realpath(source.path) !== source.path) throw new Error('unsafe source');
          if (source.kind === 'transcript') {
            const roots = [session.worktree, ...Object.values(session.repos || {}).map(repo => repo.worktree),
              service.tmpCleanup?.sessionDir(session.name), path.join(service.stateDir, 'uploads', thread), path.join(service.stateDir, 'screens', thread)];
            const removedByCleanup = roots.filter(Boolean).some(root => {
              const relative = path.relative(root, source.path);
              return !relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
            });
            // Provider session homes are outside Archive's source trees. Keep
            // their bound transcript private and available for exact lookup.
            if (!removedByCleanup) { source.state = 'retained'; write(file, record); continue; }
          }
          const registered = source.kind === 'capture' ? source : { path: source.path, dev: String(stat.dev), ino: String(stat.ino) };
          opened = await openSource({ sourcePath: source.path, stateDir: service.stateDir, captureRecords: [registered], allowedRoots: [], allowedPaths: [source.path], maxBytes: 256 * 1024 * 1024, credentialPaths: [service.config?.secret_file, ...service.uploadCredentialPaths()].filter(Boolean) });
          if (opened.realPath !== source.path || String(opened.stat.dev) !== registered.dev || String(opened.stat.ino) !== registered.ino) throw new Error('source changed');
          await fsp.mkdir(copyDir, { recursive: true, mode: 0o700 });
          const target = path.join(copyDir, hash([source.kind, source.path, registered.dev, registered.ino]));
          const part = `${target}.${crypto.randomUUID()}.tmp`;
          try {
            const out = await fsp.open(part, 'wx', 0o600);
            try { for await (const chunk of opened.handle.createReadStream({ autoClose: false })) await out.writeFile(chunk); await out.sync(); } finally { await out.close(); }
            const after = await opened.handle.stat({ bigint: true });
            if (after.dev !== opened.stat.dev || after.ino !== opened.stat.ino || after.size !== opened.stat.size || after.mtimeNs !== opened.stat.mtimeNs || after.ctimeNs !== opened.stat.ctimeNs) throw new Error('source changed');
            await fsp.rename(part, target);
            const copyDirHandle = await fsp.open(copyDir, 'r');
            try { await copyDirHandle.sync(); } finally { await copyDirHandle.close(); }
          } finally { await fsp.rm(part, { force: true }); }
          source.state = 'copied'; source.copy = target; write(file, record);
        } catch { return { state: 'pending', reason: 'source custody is waiting to copy', stop_required: stopRequired }; }
        finally { if (opened) await opened.handle.close(); }
      }
      record.state = 'preserved'; write(file, record);
      return disposition();
    });
  }
  return { pending, preserve, receipt: (thread, binding, session) => {
    const { record } = saved(thread, binding, session);
    return record?.state === 'preserved' ? { stop_required: record.stop_required === true } : null;
  } };
}
module.exports = { createVerifierRecoveryCustody };
