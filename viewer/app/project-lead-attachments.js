'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { appError } = require('./state.js');

async function register(hub, thread, uploadedPath, name) {
  const file = path.basename(uploadedPath);
  if (!path.isAbsolute(uploadedPath) || !file || file === '.' || file === '..') throw appError(502, 'invalid upload response');
  const entry = { ref: crypto.randomUUID(), file, name, path: uploadedPath };
  thread._project_lead_uploads ||= {};
  thread._project_lead_uploads[entry.ref] = entry;
  await hub.save(thread);
  return entry;
}

async function resolve(hub, thread, refs) {
  if (refs === undefined) return [];
  if (!Array.isArray(refs) || refs.some(ref => typeof ref !== 'string' || !ref)) throw appError(400, 'invalid attachment references');
  const entries = refs.map(ref => thread._project_lead_uploads?.[ref]);
  if (entries.some(entry => !entry)) throw appError(400, 'attachment reference not found');
  if (!entries.length) return [];
  const result = await hub.client.passThrough(thread.machine, '/v1/uploads/resolve', 'POST', { thread_id: thread.id, files: entries.map(entry => entry.file) });
  if (result.status !== 200 || !Array.isArray(result.body?.files) || result.body.files.length !== entries.length || result.body.files.some((item, i) => item.file !== entries[i].file || item.path !== entries[i].path)) throw appError(400, 'attachment unavailable');
  return entries.map(entry => ({ ...entry }));
}

function publicAttachments(entries) {
  return entries.map(({ ref, file, name }) => ({ ref, file, name }));
}

module.exports = { register, resolve, publicAttachments };
