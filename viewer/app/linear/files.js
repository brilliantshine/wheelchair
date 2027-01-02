'use strict';
const { isDeepStrictEqual } = require('node:util');
const { LinearError, testBaseUrl } = require('./client');
const { UPLOAD_WINDOW, uploadBinding } = require('./upload-plans');

const LIMIT = 10 * 1024 * 1024;
const CONTENT_TYPE = 'application/json';
const ASSET_ORIGIN = 'https://uploads.linear.app';
const SIGNED_ORIGINS = new Set([ASSET_ORIGIN, 'https://storage.googleapis.com']);
const FORBIDDEN_HEADER = /^(authorization|cookie2?|proxy-.*|host|connection|expect|upgrade|transfer-encoding|te|trailer|referer|origin)$/i;
const ISSUE_GUARD = 'query FileIssueAssignee($id: String!) { issue(id: $id) { id assignee { id } } }';
const UPLOAD = 'mutation FileUpload($filename: String!, $size: Int!, $type: String!) { fileUpload(filename: $filename, size: $size, contentType: $type, makePublic: false) { success uploadFile { assetUrl uploadUrl size contentType headers { key value } } } }';

const idValue = value => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\s\x00-\x1f\x7f]/.test(value);
function fileUrl(value, signed = false) {
  try {
    if (typeof value !== 'string' || value.length > 8192 || !/^https:\/\//i.test(value) || /[\s\\#]/.test(value)) return null;
    const url = new URL(value);
    if (url.username || url.password || url.port || url.pathname === '/') return null;
    if (signed ? SIGNED_ORIGINS.has(url.origin) : url.origin === ASSET_ORIGIN && !url.search && url.href === value) return url;
  } catch { /* Treat malformed and untrusted URLs alike. */ }
  return null;
}
function destination(client, url) {
  const fixture = testBaseUrl({ WHEELCHAIR_LINEAR_TEST_URL: client.baseUrl });
  return fixture ? fixture + url.pathname + url.search : url.href;
}
function guardAssignee(issueId, assigneeId) {
  return async query => {
    const { issue } = await query('FileIssueAssignee', ISSUE_GUARD, { id: issueId });
    if (!issue || issue.id !== issueId) throw new LinearError('not-found', { sent: false });
    if (!Object.hasOwn(issue, 'assignee') || issue.assignee !== null && !idValue(issue.assignee?.id)) throw new LinearError('linear-error', { sent: false });
    if ((issue.assignee?.id ?? null) !== assigneeId) throw new LinearError('conflict', { sent: false });
  };
}
function uploadHeaders(file, size) {
  if (file.size !== size || file.contentType !== CONTENT_TYPE || !Array.isArray(file.headers) || file.headers.length > 32) throw new LinearError('linear-error');
  const headers = new Headers({ 'content-type': CONTENT_TYPE, 'cache-control': 'public, max-age=31536000' });
  const seen = new Set();
  for (const { key, value } of file.headers) {
    const name = typeof key === 'string' && key.toLowerCase();
    if (!name || typeof value !== 'string' || value.length > 8192 || FORBIDDEN_HEADER.test(name) || seen.has(name)
      || name === 'content-type' && value !== CONTENT_TYPE || name === 'content-length' && value !== String(size)) throw new LinearError('linear-error');
    seen.add(name);
    headers.set(name, value);
  }
  return headers;
}
async function boundedBytes(response) {
  if (response.status !== 200) throw new LinearError('linear-error');
  const size = Number(response.headers.get('content-length'));
  if (size > LIMIT) throw new LinearError('invalid');
  if (!response.body) throw new LinearError('linear-error');
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > LIMIT) throw new LinearError('invalid');
      chunks.push(value);
    }
    return Buffer.concat(chunks, length);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
async function download(client, check, { assetUrl }) {
  const url = fileUrl(assetUrl);
  if (!url) throw new LinearError('invalid', { sent: false });
  const bytes = await client.getAsset(destination(client, url), boundedBytes, { check });
  if (!check()) throw new LinearError('workspace-changed', { sent: false });
  return bytes;
}
function signingInstructions(file, size) {
  const signed = fileUrl(file?.uploadUrl, true);
  try {
    if (signed) return { signed, headers: uploadHeaders(file, size) };
  } catch { /* Return a service error without exposing signing instructions. */ }
  throw new LinearError('linear-error', { sent: false });
}
async function put(client, check, body, plan, plans) {
  const { assetUrl } = plan;
  const { signed, headers } = signingInstructions(plan.file, body.length);
  const assignment = guardAssignee(plan.binding.issueId, plan.binding.assigneeId);
  const beforeSend = async query => {
    await assignment(query);
    if (client.now() >= plan.expiresAt) throw new LinearError('upload-pending', { sent: false });
  };
  await client.putAsset(destination(client, signed), headers, body, { check, beforeSend });
  await plans?.remove(assetUrl).catch(() => {});
  if (!check()) throw new LinearError('workspace-changed', { sent: true });
  return { assetUrl };
}
async function resumeUpload(client, check, assetUrl, body, binding, plans) {
  if (!fileUrl(assetUrl)) throw new LinearError('invalid', { sent: false });
  // An unreadable plan cannot authorize another PUT. The asset can still be checked.
  const plan = await plans?.read(assetUrl).catch(() => null);
  if (plan && (plan.assetUrl !== assetUrl || !isDeepStrictEqual(plan.binding, binding))) {
    throw new LinearError('conflict', { sent: false });
  }
  let saved;
  try { saved = await download(client, check, { assetUrl }); }
  catch (error) {
    if (error.kind !== 'not-found') throw error;
    if (Number.isFinite(plan?.expiresAt)) {
      if (client.now() < plan.expiresAt) return put(client, check, body, plan, plans);
      await plans.remove(assetUrl).catch(() => {});
    }
    if (!check()) throw new LinearError('workspace-changed', { sent: false });
    throw new LinearError('upload-pending', { sent: false });
  }
  if (!body.equals(saved)) throw new LinearError('conflict', { sent: false });
  await plans?.remove(assetUrl).catch(() => {});
  if (!check()) throw new LinearError('workspace-changed', { sent: false });
  return { assetUrl };
}
async function upload(client, check, input, plans, scope) {
  const { issueId, assigneeId, bytes, filename = 'wheelchair-handoff.json', assetUrl, onAsset } = input;
  if (!idValue(issueId) || !idValue(assigneeId) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > LIMIT
    || typeof filename !== 'string' || !/^[\w.-]{1,128}\.json$/i.test(filename) || onAsset !== undefined && typeof onAsset !== 'function') throw new LinearError('invalid', { sent: false });
  const body = Buffer.from(bytes);
  const binding = uploadBinding(input, body, scope);
  if (assetUrl !== undefined) return resumeUpload(client, check, assetUrl, body, binding, plans);
  const assignment = guardAssignee(issueId, assigneeId);
  let expiresAt;
  const beforeSend = async query => {
    await assignment(query);
    // Linear gives a minute from URL generation. Start the clock before negotiation is sent.
    expiresAt = client.now() + UPLOAD_WINDOW;
  };
  const data = await client.query('FileUpload', UPLOAD, { filename, size: body.length, type: CONTENT_TYPE }, { check, beforeSend });
  const file = data.fileUpload?.success === true && data.fileUpload.uploadFile;
  const asset = fileUrl(file?.assetUrl);
  if (!asset) throw new LinearError('linear-error', { sent: false });
  signingInstructions(file, body.length);
  const plan = { assetUrl: asset.href, expiresAt, binding, file: { uploadUrl: file.uploadUrl, size: file.size, contentType: file.contentType, headers: file.headers } };
  if (!check()) throw new LinearError('workspace-changed', { sent: false });
  try { if (client.now() < expiresAt) await plans?.save(plan); }
  catch { throw new LinearError('linear-error', { sent: false }); }
  if (!check()) throw new LinearError('workspace-changed', { sent: false });
  // Persist the stable storage identity before the first request that can send bytes.
  await onAsset?.(asset.href);
  return put(client, check, body, plan, plans);
}
module.exports = { download, upload, fileUrl, guardAssignee, idValue, LIMIT };
