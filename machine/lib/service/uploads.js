'use strict';
const path = require('node:path');
const { threadName, uploadName, storedName, die, json } = require('./values');
const { mkdir, readJson, atomicWrite } = require('./files');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { UPLOAD_LIMIT, HUB_HEADER, IMAGE_TYPES } = require('./constants');
const { openUploadSource } = require('../upload-source');
const fs = require('node:fs');
const { readCaptures } = require('../upload-scope');
const { adapters } = require('./adapters');
const { requestJson } = require('./http');
const { pipeline } = require('node:stream/promises');

class UploadsMethods {
  async reserveUpload(id, name) {
    const dir = path.join(this.stateDir, 'uploads', threadName(id));
    await mkdir(dir);
    const entries = await fsp.readdir(dir);
    entries.push(...await fsp.readdir(path.join(this.stateDir, 'kept', id)).catch(error => { if (error.code === 'ENOENT') return []; throw error; }));
    let n = entries.reduce((max, entry) => Math.max(max, Number(/^(\d+)-/.exec(entry)?.[1] || 0)), 0) + 1;
    for (;;) {
      const target = path.join(dir, `${n}-${uploadName(name)}`);
      try {
        // Temporary names are outside the public stored-basename namespace.
        const temporary = path.join(dir, `.upload-${crypto.randomUUID()}.part`);
        const file = await fsp.open(temporary, 'wx', 0o600);
        try { await fsp.access(target); await file.close(); await fsp.unlink(temporary); n++; continue; }
        catch (error) { if (error.code !== 'ENOENT') { await file.close(); await fsp.unlink(temporary); throw error; } }
        return { target, temporary, file };
      } catch (error) { if (error.code !== 'EEXIST') throw error; n++; }
    }
  }
  // vouched: the hub has checked the thread is open with a live lead (which may still be waiting
  // for room or starting, with no session here yet), so only closing or archived threads are
  // refused. Archive removes the files like any other.
  async upload(id, name, request, vouched) {
    threadName(id);
    const requests = this.uploadRequests.get(id) || new Set();
    this.uploadRequests.set(id, requests);
    requests.add(request);
    try {
      return await this.withThreadLock(id, async () => {
        const lead = Object.values(this.sessions).some(s => s.thread_id === id && s.role === 'lead' && !s.archived_pending && s.status !== 'stopped');
        if (this.closingThreads.has(id) || this.archivedThreads.has(id) || !(vouched || lead)) throw Object.assign(new Error('thread is not writable'), { status: 409 });
        const { target, temporary, file } = await this.reserveUpload(id, name);
        try {
          let size = 0;
          for await (const chunk of request.iterator({ destroyOnReturn: false })) {
            if (this.closingThreads.has(id)) throw Object.assign(new Error('thread is closing'), { status: 409 });
            size += chunk.length;
            if (size > UPLOAD_LIMIT) { request.pause(); throw Object.assign(new Error('file exceeds 25 MB'), { status: 413 }); }
            await file.writeFile(chunk);
          }
          if (this.closingThreads.has(id)) throw Object.assign(new Error('thread is closing'), { status: 409 });
          await file.close();
          await fsp.rename(temporary, target);
          return target;
        } catch (error) {
          await file.close().catch(() => {});
          await fsp.unlink(temporary).catch(() => {});
          if (this.closingThreads.has(id)) throw Object.assign(new Error('thread is closing'), { status: 409 });
          throw error;
        }
      });
    } finally {
      requests.delete(request);
      if (!requests.size) this.uploadRequests.delete(id);
    }
  }
  validateUploadSelection(files) {
    if (!Array.isArray(files) || files.length < 1 || files.length > 100 || files.some(name => !storedName(name) || name.length > 255)) die('invalid upload selection');
  }
  async requireCompletedHandoff(id, name) {
    if (!name.startsWith('0-wc-handoff-')) return;
    const match = /^0-wc-handoff-([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})-/.exec(name);
    const record = match && await readJson(path.join(this.stateDir, 'upload-handoffs', match[1], 'record.json'), null);
    if (!record?.complete || record.request?.target_thread_id !== id || !Array.isArray(record.files) || !record.files.some(item => item.file === name && item.path === path.join(this.stateDir, 'uploads', id, name))) throw Object.assign(new Error('not found'), { status: 404 });
  }
  async openStoredUpload(id, name) {
    await this.requireCompletedHandoff(id, name);
    const dir = path.join(this.stateDir, 'uploads', id), source = path.join(dir, name);
    let st;
    try { st = await fsp.lstat(source); } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw Object.assign(new Error(`upload not found: ${name}`), { status: 404 });
      throw error;
    }
    if (!st.isFile() || st.isSymbolicLink()) throw Object.assign(new Error(`unsafe upload: ${name}`), { status: 422 });
    return openUploadSource({ sourcePath: source, stateDir: this.stateDir, sessionRoots: [dir], allowedRoots: [dir], maxBytes: UPLOAD_LIMIT, credentialPaths: this.uploadCredentialPaths() });
  }
  async resolveUploads(input) {
    const id = threadName(input.thread_id); this.validateUploadSelection(input.files);
    const leave = this.archiveConfirmed.enterAdmission(id);
    try { return await this.withThreadLock(id, async () => {
      if (this.archiveInputClosed(id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      const files = [];
      for (const name of input.files) {
        const opened = await this.openStoredUpload(id, name);
        try { files.push({ file: name, path: path.join(this.stateDir, 'uploads', id, name) }); } finally { await opened.handle.close(); }
      }
      if (this.archiveInputClosed(id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      return { files };
    }); } finally { leave(); }
  }
  async handoffUploads(input) {
    const source = threadName(input.source_thread_id), target = threadName(input.target_thread_id);
    this.validateUploadSelection(input.files);
    if (typeof input.operation_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.operation_id) || typeof input.message !== 'string') die('invalid handoff');
    const request = { source_thread_id: source, target_thread_id: target, operation_id: input.operation_id, message: input.message, files: input.files };
    const journal = path.join(this.stateDir, 'upload-handoffs', input.operation_id.toLowerCase());
    const staging = path.join(this.stateDir, 'uploads', target, `.handoff-${input.operation_id.toLowerCase()}`);
    return this.withThreadLock(`\0handoff:${input.operation_id.toLowerCase()}`, async () => {
      let record = await readJson(path.join(journal, 'record.json'), null);
      if (record && JSON.stringify(record.request) !== JSON.stringify(request)) throw Object.assign(new Error('handoff operation payload changed'), { status: 409 });
      if (record?.complete) return { files: record.files };
      const leaves = [];
      try {
        for (const id of [...new Set([source, target])]) leaves.push(this.archiveConfirmed.enterAdmission(id));
        const ids = [...new Set([source, target])].sort();
        const locked = async index => index === ids.length ? execute() : this.withThreadLock(ids[index], () => locked(index + 1));
        const execute = async () => {
          const check = () => { if (this.archiveInputClosed(source) || this.archiveInputClosed(target)) throw Object.assign(new Error('thread is archiving'), { status: 409 }); };
          check();
          if (!record) {
            await mkdir(journal);
            record = { request, staged: false };
            await atomicWrite(path.join(journal, 'record.json'), json(record));
          }
          if (!record.staged) {
            const files = [];
            await mkdir(staging);
            for (let i = 0; i < input.files.length; i++) {
              check(); const opened = await this.openStoredUpload(source, input.files[i]);
              try {
                const data = Buffer.alloc(Number(opened.stat.size) + 1);
                let size = 0;
                while (size < data.length) {
                  const { bytesRead } = await opened.handle.read(data, size, data.length - size, size);
                  if (!bytesRead) break;
                  size += bytesRead;
                }
                if (BigInt(size) !== opened.stat.size) throw Object.assign(new Error('upload changed during read'), { status: 422 });
                const bytes = data.subarray(0, size);
                const name = `0-wc-handoff-${input.operation_id.toLowerCase()}-${i}-${uploadName(input.files[i].replace(/^\d+-/, ''))}`;
                const stage = path.join(staging, `stage-${i}`);
                await atomicWrite(stage, bytes);
                files.push({ file: name, path: path.join(this.stateDir, 'uploads', target, name), hash: crypto.createHash('sha256').update(bytes).digest('hex') });
              } finally { await opened.handle.close(); }
            }
            check(); record = { request, staged: true, files };
            await atomicWrite(path.join(journal, 'record.json'), json(record));
          }
          check(); await mkdir(path.join(this.stateDir, 'uploads', target));
          for (let i = 0; i < record.files.length; i++) {
            check(); const item = record.files[i], stage = path.join(staging, `stage-${i}`);
            try {
              const st = await fsp.lstat(item.path);
              if (!st.isFile() || st.isSymbolicLink() || st.size > UPLOAD_LIMIT || crypto.createHash('sha256').update(await fsp.readFile(item.path)).digest('hex') !== item.hash) throw Object.assign(new Error('handoff destination collision'), { status: 409 });
            } catch (error) {
              if (error.code !== 'ENOENT') throw error;
              const part = path.join(staging, `publish-${crypto.randomUUID()}`);
              try {
                await fsp.copyFile(stage, part, fs.constants.COPYFILE_EXCL);
                await fsp.rename(part, item.path);
              } finally { await fsp.unlink(part).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
            }
          }
          check();
          record = { request, complete: true, files: record.files.map(({ file, path: p }) => ({ file, path: p })) };
          await atomicWrite(path.join(journal, 'record.json'), json(record));
          await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
          return { files: record.files };
        };
        return await locked(0);
      } finally { for (const leave of leaves.reverse()) leave(); }
    });
  }
  // Capture authority comes only from machine-owned session records.
  uploadCaptureSources(agent) {
    const records = [agent, ...Object.values(this.sessions).filter(s => s.thread_id === agent.thread_id
      && s.started_by === agent.name && s.started_by_instance === agent.session_instance && ['worker', 'verifier'].includes(s.role))];
    for (const source of agent.comparison_capture_sources || []) {
      const current = this.sessions[source.name];
      if (current && current.thread_id === agent.thread_id && current.session_instance === source.session_instance) records.push(current);
    }
    return records.filter(s => s.session_instance).flatMap(s => readCaptures(this.stateDir, s));
  }
  uploadCredentialPaths() {
    const credentials = [typeof this.config.secret_file === 'string' && this.config.secret_file ? path.resolve(this.config.secret_file) : null, ...Object.values(this.sessions).map(s => s.account_dir)];
    for (const adapter of Object.values(adapters)) {
      if (adapter.usual) credentials.push(adapter.usual());
      credentials.push(...Object.values(adapter.loginEnv(null) || {}));
    }
    return credentials.filter(p => typeof p === 'string' && path.isAbsolute(p));
  }
  async openCardSource(agent, sourcePath, image) {
    const credentials = this.uploadCredentialPaths();
    const roots = [path.join(this.stateDir, 'worktrees'), agent.worktree, ...Object.values(agent.repos || {}).map(r => r.worktree)].filter(Boolean);
    try {
      return await openUploadSource({ sourcePath, stateDir: this.stateDir, image, maxBytes: UPLOAD_LIMIT,
        sessionRoots: roots, captureRecords: this.uploadCaptureSources(agent),
        ...(agent.project_lead || agent.transport === 'native' ? { allowedRoots: [agent.worktree] } : {}),
        allowCapturedImage: agent.transport === 'native' && agent.role === 'sub-lead' && !!agent.comparison_build,
        credentialPaths: credentials });
    } catch (error) {
      if (agent.project_lead) throw Object.assign(new Error('a project lead can only send files from its own folder'), { status: 403 });
      throw Object.assign(new Error(image ? 'source refused' : 'file is inside the wheelchair state folder'), { status: 422 });
    }
  }
  async openAttachmentSource(agent, sourcePath) {
    const selection = require('../native/selection');
    const owner = this.nativeOwners?.owners.get(agent.name);
    const current = selection.commandAccess(this.options, { ...agent, project: agent.native_project });
    const saved = owner?.commandAccess ?? (owner?.coordinatorShell ? 'full' : null);
    if (agent.transport !== 'native' || !current || saved !== current || !this.nativeOwners.matches(owner, agent)
        || !this.isAgentLive(agent) || !selection.groupBinding(this.options, agent)) return null;
    const roots = [...(agent.repos ? Object.values(agent.repos).map(r => r.worktree) : [agent.worktree]),
      this.tmpCleanup.sessionDir(agent.name)].filter(Boolean);
    return openUploadSource({ sourcePath, stateDir: this.stateDir, image: true, maxBytes: UPLOAD_LIMIT,
      sessionRoots: roots, allowedRoots: roots, captureRecords: this.uploadCaptureSources(agent),
      allowCapturedImage: agent.role === 'sub-lead' && !!agent.comparison_build,
      credentialPaths: this.uploadCredentialPaths() });
  }
  async authorizeSpecialAttachment(agent, targetThreadId, canonicalPath) {
    if (!this.config.hub_url) throw Object.assign(new Error('hub unavailable'), { status: 503 });
    const relayPath = agent.project_lead ? 'project-lead' : 'assistant';
    let relay;
    try {
      relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${relayPath}`, 'POST',
        { [HUB_HEADER]: await this.secret() }, { action: 'thread', thread: targetThreadId, calling_session: agent.name }, 10000);
    } catch {
      throw Object.assign(new Error('hub unavailable'), { status: 503 });
    }
    if (relay.status !== 200) throw Object.assign(new Error('attachment not authorized'), { status: 403 });
    let parsed;
    try { parsed = JSON.parse(relay.body || '{}'); } catch { throw Object.assign(new Error('hub returned invalid JSON'), { status: 502 }); }
    if (parsed.stub === true) {
      const allowed = Array.isArray(parsed.attachments) && parsed.attachments.some(p => typeof p === 'string' && path.resolve(p) === canonicalPath);
      if (!allowed) throw Object.assign(new Error('attachment not listed on stub'), { status: 403 });
    }
  }
  async readAttachment(agent, input) {
    return require('../native/attachments').readAttachment(this, agent, input);
  }
  async copyCardSource(agent, input, image) {
    return this.withThreadLock(agent.thread_id, async () => {
      const current = this.sessions[agent.name];
      if (!current || current.session_instance !== agent.session_instance || current.archived_pending || current.status === 'stopped' || this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('session is not writable'), { status: 409 });
      const label = image ? 'image' : 'file';
      if (typeof input.path !== 'string' || !path.isAbsolute(input.path)) throw Object.assign(new Error(label + ' path must be absolute'), { status: 422 });
      if (image && !IMAGE_TYPES[path.extname(input.path).toLowerCase()]) throw Object.assign(new Error('unsupported image extension'), { status: 422 });
      let before;
      try { before = await (image || current.project_lead ? fsp.stat(input.path) : fsp.lstat(input.path)); }
      catch { throw Object.assign(new Error(label + ' does not exist'), { status: 422 }); }
      if (!before.isFile()) throw Object.assign(new Error(label + ' is not a regular file'), { status: 422 });
      if (before.size > UPLOAD_LIMIT) throw Object.assign(new Error(label + ' exceeds 25 MB'), { status: 422 });
      const opened = await this.openCardSource(current, input.path, image);
      let target, temporary, file;
      try {
        if (this.options.afterUploadOpen) await this.options.afterUploadOpen();
        ({ target, temporary, file } = await this.reserveUpload(agent.thread_id, path.basename(input.path)));
        await pipeline(opened.handle.createReadStream({ autoClose: false }), file.createWriteStream());
        if (this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
        await fsp.rename(temporary, target);
      } catch (error) {
        if (file) await file.close().catch(() => {});
        if (temporary) await fsp.unlink(temporary).catch(() => {});
        throw error;
      } finally { await opened.handle.close().catch(() => {}); }
      if (image) return { ...input, path: target };
      return { kind: 'file', path: target, title: input.title, name: uploadName(path.basename(input.path)), size: Number(opened.stat.size) };
    });
  }
  async copyImage(agent, input) {
    if (this.options.beforeImageLock) await this.options.beforeImageLock();
    return this.copyCardSource(agent, input, true);
  }
  async copyFile(agent, input) { return this.copyCardSource(agent, input, false); }
}
module.exports = { UploadsMethods };
