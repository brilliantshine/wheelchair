'use strict';
const { appError } = require('../state');
const { sendLinearError } = require('../linear/route-errors');
const string = value => typeof value === 'string' && value.length > 0;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => object(value) && Object.keys(value).every(key => allowed.includes(key));
const revision = value => Number.isSafeInteger(value) && value >= 0;
async function dispatch(hub, request, response, url, bits, body, send) {
  const action = bits[1], setup = hub.linearSetup;
  if (request.method === 'GET') {
    if (bits.length > 2 || action && action !== 'issues') throw appError(404, 'Not found');
    const allowed = action === 'issues' ? ['machine', 'project', 'query', 'after'] : ['machine', 'project'];
    if ([...url.searchParams.keys()].some(key => !allowed.includes(key)) || !string(url.searchParams.get('machine')) || !string(url.searchParams.get('project'))) throw appError(400, 'Invalid request');
    const input = { machine: url.searchParams.get('machine'), project: url.searchParams.get('project') };
    if (action === 'issues') return send(response, 200, await setup.issues({ ...input, query: url.searchParams.get('query') || '', after: url.searchParams.get('after') || null }));
    return send(response, 200, await setup.view(input));
  }
  if (request.method !== 'POST' || bits.length !== 2) throw appError(405, 'Method not allowed');
  const common = ['machine', 'project', ...(action === 'start' ? [] : ['id'])];
  const fields = { start: [], pause: [], wake: [], approve: ['rev'], resume: ['rev'], 'compare-new': [],
    row: ['item', 'row_rev', 'action', 'team_id', 'title', 'description', 'issue', 'into'], label: ['category', 'wanted', 'rev'] };
  if (!Object.hasOwn(fields, action)) throw appError(404, 'Not found');
  if (!keys(body, [...common, ...fields[action]]) || !common.every(key => string(body[key]))) throw appError(400, 'Invalid request');
  if (['approve', 'resume', 'label'].includes(action) && !revision(body.rev)) throw appError(400, 'Invalid request');
  if (action === 'row' && (!string(body.item) || !revision(body.row_rev) || !['create', 'link', 'merge', 'leave', 'drop'].includes(body.action))) throw appError(400, 'Invalid request');
  if (action === 'row') {
    const rowFields = { create: ['team_id', 'title', 'description'], link: ['issue'], merge: ['into'], leave: [], drop: [] };
    if (!keys(body, [...common, 'item', 'row_rev', 'action', ...rowFields[body.action]])) throw appError(400, 'Invalid request');
  }
  if (action === 'label' && (!string(body.category) || typeof body.wanted !== 'boolean')) throw appError(400, 'Invalid request');
  const methods = { start: 'start', pause: 'pause', approve: 'approve', resume: 'resume', 'compare-new': 'compareNew', row: 'saveRow', label: 'setLabel' };
  const result = action === 'wake' ? await require('./wake').ask(setup, body) : await setup[methods[action]](body);
  return send(response, 200, action === 'start' ? { ok: true } : result);
}
async function handle(...args) {
  try { return await dispatch(...args); }
  catch (error) { return sendLinearError(error, args[2], args[6]); }
}
module.exports = { handle };
