'use strict';
const { appError } = require('../state');
async function body(request) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > 16384) throw appError(413, 'Request body too large'); chunks.push(chunk); }
  try { const value = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
  catch { throw appError(400, 'Invalid request'); }
}
function exact(value, names) { return Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name)); }
async function dispatch(hub, request, response, url, bits, send) {
  const linear = hub.linear, action = bits[2], method = request.method;
  if (bits.length === 2 && method === 'GET') return send(response, 200, linear.status());
  if (bits.length !== 3) throw appError(404, 'Not found');
  const methods = { registration: 'PUT', check: 'POST', 'sign-in': 'POST', return: 'POST', 'sign-out': 'POST' };
  if (!Object.hasOwn(methods, action)) throw appError(404, 'Not found');
  if (method !== methods[action]) throw appError(405, 'Method not allowed');
  const input = await body(request);
  if (action === 'registration') {
    if (!(exact(input, ['client_id']) && typeof input.client_id === 'string') && !(exact(input, ['addresses_added']) && input.addresses_added === true)) throw appError(400, 'Invalid request');
    await linear.signin.register(input); return send(response, 200, linear.status());
  }
  if (action === 'check' || action === 'sign-in') {
    if (!exact(input, [])) throw appError(400, 'Invalid request');
    if (action === 'check') return send(response, 200, await linear.check());
    return send(response, 200, { url: await linear.signin.start(request.headers.origin) });
  }
  if (action === 'return') {
    if (!(exact(input, ['state', 'code']) && typeof input.code === 'string' && input.code) && !(exact(input, ['state', 'error']) && typeof input.error === 'string' && input.error)) throw appError(400, 'Invalid request');
    if (typeof input.state !== 'string' || !input.state) throw appError(400, 'Invalid request');
    const outcome = await linear.signin.returned(input, request.headers.origin); return send(response, 200, { outcome, status: linear.status() });
  }
  if (!exact(input, ['waiting']) || !Number.isSafeInteger(input.waiting) || input.waiting < 0) throw appError(400, 'Invalid request');
  try { const revoked = await linear.signin.signout(input.waiting); return send(response, 200, { status: linear.status(), revoked }); }
  catch (error) { if (error.status === 409 && Number.isSafeInteger(error.waiting)) return send(response, 409, { error: 'conflict', detail: error.message, waiting: error.waiting }); throw error; }
}
const SAFE_ERRORS = new Set(['Request body too large', 'Invalid request', 'Not found', 'Method not allowed', 'That is a key, not a client ID', 'Enter a valid client ID', 'Enter a client ID first', 'Sign out first', 'The return address is unavailable']);
async function handle(...args) {
  try { return await dispatch(...args); }
  catch (error) { if (SAFE_ERRORS.has(error.message) && Number.isInteger(error.status)) throw error; throw appError(500, 'Linear could not complete the request.'); }
}
module.exports = { handle };
