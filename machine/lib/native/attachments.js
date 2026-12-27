'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { openUploadSource } = require('../upload-source');
const planning = require('../planning');

const UPLOAD_LIMIT = 25 * 1024 * 1024;
const MAX_INLINE_IMAGE_BYTES = 3_750_000;
const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024;
const TEXT_PAGE_CHARS = 16384;
const IMAGE_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

const validThread = id => typeof id === 'string' && /^[A-Za-z0-9._-]+$/.test(id) && !id.includes('..');
const storedName = name => typeof name === 'string' && name.length <= 255 && /^[0-9]+-[A-Za-z0-9._-]+$/.test(name);
const err = (status, message) => Object.assign(new Error(message), { status });

function detectImageMime(buf) {
  if (!buf || buf.length < 3) return null;
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
      && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6) {
    const head = buf.subarray(0, 6).toString('ascii');
    if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF'
      && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

function paginateText(text, page) {
  const offsets = [0];
  while (offsets.at(-1) + TEXT_PAGE_CHARS < text.length) {
    const end = offsets.at(-1) + TEXT_PAGE_CHARS;
    offsets.push(end + Number(/[\uDC00-\uDFFF]/.test(text[end])));
  }
  const pages = offsets.length;
  if (page >= pages) throw err(400, 'invalid attachment page');
  return { pages, content: text.slice(offsets[page], offsets[page + 1]) };
}

async function readExact(handle, expectedSize) {
  const bytes = Number(expectedSize);
  const data = Buffer.alloc(bytes + 1);
  let offset = 0;
  while (offset < data.length) {
    const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  if (BigInt(offset) !== expectedSize) throw err(422, 'attachment changed during read');
  return data.subarray(0, offset);
}

async function matchTarget(stateDir, rawPath, threadId) {
  if (!path.isAbsolute(rawPath)) {
    if (storedName(rawPath)) return { kind: 'upload', threadId, name: rawPath, dirs: ['uploads', 'kept'] };
    throw err(422, 'attachment path must be absolute or a stored upload filename');
  }
  const resolved = path.resolve(rawPath);
  const roots = [path.resolve(stateDir)];
  try {
    const real = await fsp.realpath(stateDir);
    if (!roots.includes(real)) roots.push(real);
  } catch { /* stateDir may not exist yet in unit tests */ }
  for (const root of roots) {
    for (const bucket of ['uploads', 'kept']) {
      const base = path.join(root, bucket);
      const rel = path.relative(base, resolved);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const parts = rel.split(path.sep);
      if (parts.length === 2 && validThread(parts[0]) && storedName(parts[1])) {
        return {
          kind: 'upload',
          threadId: parts[0],
          name: parts[1],
          dirs: [bucket],
          canonicalPath: path.join(path.resolve(stateDir), bucket, parts[0], parts[1]),
        };
      }
    }
  }
  return { kind: 'workspace-image', rawPath: resolved };
}

async function openThreadUpload(service, threadId, name, dirs) {
  await service.requireCompletedHandoff(threadId, name);
  for (const bucket of dirs) {
    const dir = path.join(service.stateDir, bucket, threadId);
    const source = path.join(dir, name);
    let st;
    try { st = await fsp.lstat(source); } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      throw error;
    }
    if (!st.isFile() || st.isSymbolicLink()) throw err(422, 'unsafe attachment');
    return openUploadSource({
      sourcePath: source,
      stateDir: service.stateDir,
      sessionRoots: [dir],
      allowedRoots: [dir],
      maxBytes: UPLOAD_LIMIT,
      credentialPaths: service.uploadCredentialPaths(),
    });
  }
  throw err(404, 'attachment not found');
}

async function readAttachment(service, agent, input) {
  const rawPath = typeof input?.path === 'string' ? input.path.trim() : '';
  if (!rawPath || rawPath.length > 4096 || /[\x00-\x1f]/.test(rawPath)) throw err(400, 'invalid attachment path');
  const page = input?.page === undefined ? 0 : input.page;
  if (!Number.isSafeInteger(page) || page < 0) throw err(400, 'invalid attachment page');

  const target = await matchTarget(service.stateDir, rawPath, agent.thread_id);
  let opened;
  let workspaceImageOnly = false;

  if (target.kind === 'upload') {
    if (target.threadId !== agent.thread_id) {
      if (!(agent.project_lead || agent.assistant)) throw err(403, 'attachment belongs to another thread');
      await service.authorizeSpecialAttachment(agent, target.threadId, target.canonicalPath);
    }
    if (service.archiveInputClosed(target.threadId)) throw err(409, 'thread is archiving');
    opened = await openThreadUpload(service, target.threadId, target.name, target.dirs);
  } else {
    const allowWorkspaceImage = ['lead', 'sub-lead'].includes(agent.role)
      && !agent.project_lead && !agent.assistant && !planning.isPlanning(agent);
    opened = await service.openAttachmentSource(agent, target.rawPath);
    if (!opened && !allowWorkspaceImage) throw err(403, 'attachment path is outside thread uploads');
    if (!IMAGE_TYPES[path.extname(target.rawPath).toLowerCase()]) throw err(422, 'unsupported workspace attachment');
    if (!opened) opened = await service.openCardSource(agent, target.rawPath, true);
    workspaceImageOnly = true;
  }

  try {
    const bytes = Number(opened.stat.size);
    const file = path.basename(opened.realPath);
    const extMime = IMAGE_TYPES[path.extname(file).toLowerCase()] || null;
    if (workspaceImageOnly || extMime) {
      if (bytes === 0) {
        if (workspaceImageOnly) throw err(422, 'image is empty');
        return { kind: 'binary', file, path: opened.realPath, mime_type: extMime, bytes, reason: 'Empty image file.' };
      }
      if (bytes > MAX_INLINE_IMAGE_BYTES) {
        return {
          kind: 'binary', file, path: opened.realPath, mime_type: extMime, bytes,
          reason: `Image exceeds the ${Math.round(MAX_INLINE_IMAGE_BYTES / 10000) / 100} MB inline viewing limit.`,
        };
      }
      const buf = await readExact(opened.handle, opened.stat.size);
      const detected = detectImageMime(buf);
      if (detected) {
        return { kind: 'image', file, path: opened.realPath, mime_type: detected, bytes, data: buf.toString('base64') };
      }
      if (workspaceImageOnly) throw err(422, 'file is not a valid image');
      // Misnamed non-image upload: fall through to text/binary inspection using already-read buffer.
      if (bytes > MAX_INLINE_TEXT_BYTES) {
        return { kind: 'binary', file, path: opened.realPath, bytes, reason: 'Attachment exceeds the 2 MiB inline text reading limit.' };
      }
      let text = null;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* not UTF-8 */ }
      if (text !== null && !text.includes('\0')) {
        const { pages, content } = paginateText(text, page);
        return { kind: 'text', file, path: opened.realPath, bytes, page, pages, content };
      }
      return { kind: 'binary', file, path: opened.realPath, bytes, reason: 'Binary attachment cannot be displayed as text.' };
    }

    if (bytes > MAX_INLINE_TEXT_BYTES) {
      if (bytes <= MAX_INLINE_IMAGE_BYTES) {
        const probe = Buffer.alloc(12);
        const { bytesRead } = await opened.handle.read(probe, 0, 12, 0);
        if (detectImageMime(probe.subarray(0, bytesRead))) {
          const buf = await readExact(opened.handle, opened.stat.size);
          const detected = detectImageMime(buf);
          if (detected) {
            return { kind: 'image', file, path: opened.realPath, mime_type: detected, bytes, data: buf.toString('base64') };
          }
        }
      }
      return { kind: 'binary', file, path: opened.realPath, bytes, reason: 'Attachment exceeds the 2 MiB inline text reading limit.' };
    }

    const buf = await readExact(opened.handle, opened.stat.size);
    const detected = detectImageMime(buf);
    if (detected) {
      return { kind: 'image', file, path: opened.realPath, mime_type: detected, bytes, data: buf.toString('base64') };
    }
    let text = null;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* not UTF-8 */ }
    if (text !== null && !text.includes('\0')) {
      const { pages, content } = paginateText(text, page);
      return { kind: 'text', file, path: opened.realPath, bytes, page, pages, content };
    }
    return { kind: 'binary', file, path: opened.realPath, bytes, reason: 'Binary attachment cannot be displayed as text.' };
  } finally {
    await opened.handle.close().catch(() => {});
  }
}

module.exports = { readAttachment, detectImageMime, MAX_INLINE_IMAGE_BYTES, MAX_INLINE_TEXT_BYTES };
