'use strict';
const { appError } = require('../state');
async function body(request) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > 16384) throw appError(413, 'Request body too large'); chunks.push(chunk); }
  try { const value = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
  catch { throw appError(400, 'Invalid request'); }
}
function exact(value, names) { return Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name)); }
const string = value => typeof value === 'string' && value.length > 0;
const nullable = value => value === null || string(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const project = value => value && typeof value === 'object' && !Array.isArray(value) && exact(value, ['machine', 'path']) && string(value.machine) && string(value.path);
function workspace(linear, id) {
  const item = linear.items.get(id);
  if (!item || !item.signedIn()) throw appError(404, 'Not found');
  return item;
}
async function dispatch(hub, request, response, url, bits, send) {
  const linear = hub.linear, action = bits[2], method = request.method;
  if (bits.length === 2) {
    if (method !== 'GET') throw appError(405, 'Method not allowed');
    return send(response, 200, { workspaces: await linear.workspaces(), registration_url: linear.registration.link(), addresses: linear.registration.addresses });
  }
  if (bits.length !== 3) throw appError(404, 'Not found');
  const methods = { project: ['GET', 'PUT'], check: ['POST'], 'sign-in': ['POST'], return: ['POST'], addresses: ['POST'], 'sign-out': ['POST'] };
  if (!Object.hasOwn(methods, action)) throw appError(404, 'Not found');
  if (!methods[action].includes(method)) throw appError(405, 'Method not allowed');
  if (action === 'project' && method === 'GET') {
    const input = { machine: url.searchParams.get('machine'), path: url.searchParams.get('path') };
    if (!project(input)) throw appError(400, 'Invalid request');
    return send(response, 200, await linear.projectView(input));
  }
  const input = await body(request);
  try {
    if (action === 'project') {
      if (!exact(input, ['project', 'from', 'workspace_id', 'waiting']) || !project(input.project) || !nullable(input.from) || !nullable(input.workspace_id) || !count(input.waiting)) throw appError(400, 'Invalid request');
      await linear.projects.move(input.project, { from: input.from, to: input.workspace_id, waiting: input.waiting });
      return send(response, 200, await linear.projectView(input.project));
    }
    if (action === 'return') {
      if (!(exact(input, ['state', 'code']) && string(input.code)) && !(exact(input, ['state', 'error']) && string(input.error)) || !string(input.state)) throw appError(400, 'Invalid request');
      return send(response, 200, await linear.attempts.returned(input, request.headers.origin));
    }
    if (action === 'sign-in') {
      const fresh = exact(input, ['project', 'client_id', 'from', 'waiting']) && project(input.project) && typeof input.client_id === 'string' && nullable(input.from) && count(input.waiting);
      const reconnect = string(input.workspace_id) && Object.keys(input).every(key => ['workspace_id', 'client_id', 'project'].includes(key)) && (!Object.hasOwn(input, 'client_id') || typeof input.client_id === 'string') && (!Object.hasOwn(input, 'project') || project(input.project));
      if (!fresh && !reconnect) throw appError(400, 'Invalid request');
      return send(response, 200, { url: await linear.attempts.start(input, request.headers.origin) });
    }
    if (action === 'sign-out') {
      if (!exact(input, ['workspace_id', 'waiting', 'projects']) || !string(input.workspace_id) || !count(input.waiting) || !Array.isArray(input.projects) || !input.projects.every(string)) throw appError(400, 'Invalid request');
      return send(response, 200, { revoked: await workspace(linear, input.workspace_id).signin.signout(input) });
    }
    if (!exact(input, ['workspace_id']) || !string(input.workspace_id)) throw appError(400, 'Invalid request');
    const item = workspace(linear, input.workspace_id);
    if (action === 'check') await item.check();
    else { await item.registration.added(); await linear.changed(); }
    return send(response, 200, { ok: true });
  } catch (error) {
    if (error.status === 409 && count(error.waiting)) {
      const result = { error: 'conflict', detail: error.message, waiting: error.waiting };
      if (Object.hasOwn(error, 'workspace_id')) result.workspace_id = error.workspace_id;
      if (Array.isArray(error.projects)) result.projects = error.projects;
      return send(response, 409, result);
    }
    throw error;
  }
}
async function handle(...args) {
  try { return await dispatch(...args); }
  catch (error) { if (Number.isInteger(error.status)) throw error; throw appError(500, 'Linear could not complete the request.'); }
}
module.exports = { handle };
