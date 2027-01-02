'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { appError } = require('./state.js');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ATTACHMENTS = 100;
const PRIVATE_ENTRY_FIELDS = ['_file_delivery'];
const PRIVATE_THREAD_FIELDS = new Set([
  '_take_back_recovery',
  '_project_lead_uploads',
  '_project_lead_file_handoffs',
  'project_lead_handoff_receipts',
  '_linear_setup_wakes',
  '_linear_comment_offers',
]);

function safeDisplayName(name, file) {
  const base = (typeof name === 'string' ? name : '').split(/[\\/]/).pop() || '';
  const clean = base.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
  if (clean && clean !== '.' && clean !== '..') return clean;
  const fallback = String(file || '').replace(/^[0-9]+-/, '').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
  return fallback && fallback !== '.' && fallback !== '..' ? fallback : 'file';
}

async function register(hub, thread, uploadedPath, name) {
  if (typeof uploadedPath !== 'string') throw appError(502, 'invalid upload response');
  const file = path.basename(uploadedPath);
  if (!path.isAbsolute(uploadedPath) || !file || file === '.' || file === '..') throw appError(502, 'invalid upload response');
  const entry = { ref: crypto.randomUUID(), file, name: safeDisplayName(name, file), path: uploadedPath };
  thread._project_lead_uploads ||= {};
  thread._project_lead_uploads[entry.ref] = entry;
  await hub.save(thread);
  return { ...entry };
}

async function resolve(hub, thread, refs) {
  if (refs === undefined) return [];
  if (!Array.isArray(refs) || refs.length > MAX_ATTACHMENTS || refs.some(ref => typeof ref !== 'string' || !UUID_RE.test(ref))) {
    throw appError(400, 'invalid attachment references');
  }
  if (!refs.length) return [];
  const uploads = thread._project_lead_uploads;
  const entries = refs.map(ref => (uploads && typeof uploads === 'object' && !Array.isArray(uploads) && Object.hasOwn(uploads, ref) ? uploads[ref] : null));
  if (entries.some((entry, i) => !entry || typeof entry !== 'object' || entry.ref !== refs[i] || typeof entry.file !== 'string' || !entry.file || typeof entry.path !== 'string' || !entry.path)) {
    throw appError(400, 'attachment reference not found');
  }
  let result;
  try {
    result = await hub.client.passThrough(thread.machine, '/v1/uploads/resolve', 'POST', { thread_id: thread.id, files: entries.map(entry => entry.file) });
  } catch (error) {
    if (error.status) throw error;
    throw appError(502, `${thread.machine} isn't reachable.`);
  }
  if (result.status !== 200 || !Array.isArray(result.body?.files) || result.body.files.length !== entries.length || result.body.files.some((item, i) => !item || item.file !== entries[i].file || item.path !== entries[i].path)) {
    if (result.status === 409) throw appError(409, result.body?.error || 'thread is archiving');
    throw appError(400, 'attachment unavailable');
  }
  return entries.map(entry => ({
    ref: entry.ref,
    file: entry.file,
    name: safeDisplayName(entry.name, entry.file),
    path: entry.path,
  }));
}

function publicAttachments(entries) {
  return (Array.isArray(entries) ? entries : []).map(({ ref, file, name }) => ({
    ref,
    file,
    name: safeDisplayName(name, file),
  }));
}

function publicChatAttachments(entries) {
  return (Array.isArray(entries) ? entries : []).map(({ file, name }) => ({
    file,
    name: safeDisplayName(name, file),
  }));
}

function deliveryText(text, attachments) {
  const base = typeof text === 'string' ? text : '';
  const items = Array.isArray(attachments) ? attachments : [];
  if (!items.length) return base;
  const trailer = items.map(item => `[attached: ${item.path}]`).join('\n');
  return base ? `${base}\n\n${trailer}` : trailer;
}

function sentMetadata(entry) {
  if (!entry || typeof entry !== 'object') return {};
  const hasAttachments = Array.isArray(entry.attachments);
  const hasRaw = typeof entry.raw_text === 'string';
  const hasAttribution = typeof entry.attribution === 'string' && entry.attribution.length > 0;
  if (!hasAttachments && !hasRaw && !hasAttribution) return {};
  return {
    ...(hasAttachments ? { attachments: entry.attachments } : {}),
    raw_text: hasRaw ? entry.raw_text : (typeof entry.text === 'string' ? entry.text : ''),
    ...(hasAttribution ? { attribution: entry.attribution } : {}),
    ...(entry._file_delivery ? { _file_delivery: entry._file_delivery } : {}),
  };
}

function isStructuredRecord(record) {
  return Boolean(record && typeof record === 'object' && (
    Array.isArray(record.attachments)
    || Object.hasOwn(record, 'raw_text')
    || Object.hasOwn(record, 'attribution')
    || Object.hasOwn(record, 'handoff_operation_id')
    || record.by === 'project-lead'
  ));
}

function publicStructuredEntry(record) {
  if (!isStructuredRecord(record)) return record;
  const { raw_text: rawText, attribution, handoff_operation_id: _opId, visible_text: _vis, _file_delivery, ...rest } = record;
  if (typeof rawText === 'string') rest.text = rawText;
  if (typeof attribution === 'string' && attribution) rest.by = attribution;
  if (Array.isArray(rest.attachments)) rest.attachments = publicChatAttachments(rest.attachments);
  return rest;
}

module.exports = {
  PRIVATE_THREAD_FIELDS,
  PRIVATE_ENTRY_FIELDS,
  safeDisplayName,
  register,
  resolve,
  publicAttachments,
  publicChatAttachments,
  isStructuredRecord,
  publicStructuredEntry,
  deliveryText,
  sentMetadata,
};
