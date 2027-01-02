'use strict';
const { isDeepStrictEqual } = require('node:util');
const { LinearError } = require('./client');
const { fileUrl, guardAssignee, idValue } = require('./files');

const PAGE_SIZE = 25;
const FIELDS = 'id issue { id } title subtitle metadata url updatedAt';
const PAGE = 'pageInfo { hasNextPage endCursor }';
const LIST = `query FileAttachments($id: String!, $after: String, $first: Int!, $filter: AttachmentFilter) { issue(id: $id) { id attachments(first: $first, after: $after, filter: $filter) { nodes { ${FIELDS} } ${PAGE} } } }`;
const GET = `query FileAttachment($id: String!) { attachment(id: $id) { ${FIELDS} } }`;
const operations = {
  publishAttachment: ['PublishAttachment', 'attachmentCreate', `mutation PublishAttachment($input: AttachmentCreateInput!) { attachmentCreate(input: $input) { success attachment { ${FIELDS} } } }`],
  updateAttachmentReceipt: ['UpdateAttachmentReceipt', 'attachmentUpdate', `mutation UpdateAttachmentReceipt($id: String!, $input: AttachmentUpdateInput!) { attachmentUpdate(id: $id, input: $input) { success attachment { ${FIELDS} } } }`],
  removeAttachment: ['RemoveAttachment', 'attachmentDelete', 'mutation RemoveAttachment($id: String!) { attachmentDelete(id: $id) { success } }']
};
const isAttachment = op => Object.hasOwn(operations, op);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const cursor = value => typeof value === 'string' && value.length > 0 && value.length <= 2048;
function invalid() { return new LinearError('invalid', { sent: false }); }
function malformed() { return new LinearError('linear-error', { sent: true }); }

function validateAttachment({ op, issueId, input, id, owner, expect, by_user }) {
  if (!owner || id !== undefined || expect !== undefined || by_user !== undefined || !idValue(issueId) || !object(input)
    || !fileUrl(input.asset_url) || !(idValue(input.assignee_id) || op !== 'publishAttachment' && input.assignee_id === null)) throw invalid();
  const { attachment_id: attachmentId, metadata, title, subtitle } = input;
  if (op === 'publishAttachment' && attachmentId !== undefined || op === 'updateAttachmentReceipt' && !idValue(attachmentId)
    || attachmentId !== undefined && !idValue(attachmentId)) throw invalid();
  const fields = ['assignee_id', 'asset_url', 'attachment_id'];
  if (op !== 'publishAttachment') {
    fields.push('expected_updated_at');
    if (input.expected_updated_at !== undefined &&
        (typeof input.expected_updated_at !== 'string' || !Number.isFinite(Date.parse(input.expected_updated_at)))) throw invalid();
  }
  if (op === 'removeAttachment') {
    fields.push('unless_picked_up');
    if (input.unless_picked_up !== undefined && typeof input.unless_picked_up !== 'boolean') throw invalid();
  }
  if (op !== 'removeAttachment') {
    fields.push('title', 'subtitle', 'metadata');
    if (typeof title !== 'string' || !title.trim() || title.length > 2048
      || subtitle !== undefined && (typeof subtitle !== 'string' || subtitle.length > 2048) || !object(metadata)) throw invalid();
    let json;
    try { json = JSON.stringify(metadata); } catch { throw invalid(); }
    if (!json || Buffer.byteLength(json) > 16384 || !isDeepStrictEqual(JSON.parse(json), metadata)) throw invalid();
  }
  if (Object.keys(input).some(key => !fields.includes(key))) throw invalid();
}
function recordFrom(row, issueId) {
  if (!idValue(row?.id) || row.issue?.id !== issueId || typeof row.url !== 'string'
    || typeof row.title !== 'string' || (row.subtitle !== null && typeof row.subtitle !== 'string')
    || !object(row.metadata) || typeof row.updatedAt !== 'string') throw malformed();
  return { id: row.id, issue_id: issueId, asset_url: row.url, title: row.title, subtitle: row.subtitle, metadata: row.metadata, updated_at: row.updatedAt };
}
async function page(query, { issueId, after = null, first = PAGE_SIZE, filter }) {
  if (!idValue(issueId) || after !== null && !cursor(after)) throw invalid();
  const { issue } = await query('FileAttachments', LIST, { id: issueId, after, first, filter });
  if (!issue) throw new LinearError('not-found');
  const { nodes, pageInfo } = issue.attachments || {};
  if (issue.id !== issueId || !Array.isArray(nodes) || nodes.length > first || typeof pageInfo?.hasNextPage !== 'boolean'
    || pageInfo.hasNextPage && (!cursor(pageInfo.endCursor) || pageInfo.endCursor === after)) throw malformed();
  return { attachments: nodes.map(row => recordFrom(row, issueId)), next: pageInfo.hasNextPage ? pageInfo.endCursor : null };
}
async function list(client, check, { issueId, after }) {
  const { attachments, next } = await page((name, document, variables) => client.query(name, document, variables, { check }), { issueId, after });
  if (!check()) throw new LinearError('workspace-changed', { sent: false });
  return { attachments: attachments.filter(row => fileUrl(row.asset_url)), next };
}
async function find(query, issueId, assetUrl, attachmentId) {
  if (!idValue(issueId) || !fileUrl(assetUrl) || attachmentId !== undefined && !idValue(attachmentId)) throw invalid();
  if (attachmentId !== undefined) {
    let row;
    try { ({ attachment: row } = await query('FileAttachment', GET, { id: attachmentId })); }
    catch (error) { if (error.kind === 'not-found') return null; throw error; }
    if (!row) throw malformed();
    if (row.id !== attachmentId || row.issue?.id !== issueId || row.url !== assetUrl) throw new LinearError('conflict', { sent: false });
    return recordFrom(row, issueId);
  }
  const found = await page(query, { issueId, first: 2, filter: { url: { eq: assetUrl } } });
  if (found.next || found.attachments.length > 1 || found.attachments.some(row => row.asset_url !== assetUrl)) throw malformed();
  return found.attachments[0] ?? null;
}
function matches(input, attachment) {
  return input.title === attachment.title && (input.subtitle === undefined || input.subtitle === attachment.subtitle)
    && isDeepStrictEqual(input.metadata, attachment.metadata);
}
function removed(entry) {
  return { id: entry.targetId ?? entry.input.attachment_id ?? null, issue_id: entry.issueId, asset_url: entry.input.asset_url, removed: true };
}
async function inspect(query, entry) {
  const { op, issueId, input, targetId, updatedAt } = entry;
  const attachment = await find(query, issueId, input.asset_url, targetId ?? input.attachment_id);
  if (op === 'removeAttachment' && !attachment) return { record: removed(entry) };
  if (op !== 'removeAttachment' && attachment && matches(input, attachment)) return { record: attachment };
  if (attachment && input.expected_updated_at && attachment.updated_at !== input.expected_updated_at) return { kind: 'conflict' };
  if (op === 'removeAttachment') {
    if (input.unless_picked_up && Object.keys(attachment.metadata).some(key => key.startsWith('pickup_'))) return { kind: 'conflict' };
    return { attachment };
  }
  if (op === 'publishAttachment') return attachment ? { kind: 'conflict' } : {};
  if (!attachment) return { kind: 'not-found' };
  if (updatedAt && attachment.updated_at !== updatedAt) return { kind: 'conflict' };
  return { attachment };
}
async function mutate(client, entry, check, expected) {
  const { op, id, issueId, input, targetId } = entry;
  const [name, root, document] = operations[op];
  const { title, subtitle, metadata, asset_url: url } = input;
  const display = { title, subtitle, metadata };
  const variables = op === 'publishAttachment' ? { input: { id, issueId, url, ...display } }
    : op === 'removeAttachment' ? { id: targetId } : { id: targetId, input: display };
  const assignment = guardAssignee(issueId, input.assignee_id);
  const beforeSend = async query => {
    const current = await inspect(query, entry);
    if (current.kind || Object.hasOwn(current, 'record') || current.attachment?.updated_at !== expected?.updated_at) throw new LinearError('attachment-reconcile', { sent: false });
    await assignment(query);
  };
  const data = await client.query(name, document, variables, { check, beforeSend, noResendAfterRenewal: true, alreadyRenewed: Boolean(entry.renewed) });
  if (data[root]?.success !== true) throw malformed();
  if (op === 'removeAttachment') return removed(entry);
  const record = recordFrom(data[root].attachment, issueId);
  if (record.asset_url !== url || (targetId && record.id !== targetId) || !matches(input, record)) throw malformed();
  return record;
}
function request(op, owner, { key, issueId, assetUrl, assigneeId, attachmentId, expectedUpdatedAt, unlessPickedUp, title, subtitle, metadata }) {
  const input = { asset_url: assetUrl, assignee_id: assigneeId, ...(attachmentId === undefined ? {} : { attachment_id: attachmentId }) };
  if (expectedUpdatedAt !== undefined) input.expected_updated_at = expectedUpdatedAt;
  if (unlessPickedUp !== undefined) input.unless_picked_up = unlessPickedUp;
  if (op !== 'removeAttachment') Object.assign(input, { title, ...(subtitle === undefined ? {} : { subtitle }), metadata });
  return { key, op, issueId, owner, input };
}
module.exports = { isAttachment, validateAttachment, list, find, inspect, mutate, request };
