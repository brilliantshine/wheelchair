'use strict';

const MESSAGES = {
  'signed-out': 'Linear is signed out.', ended: 'The Linear sign-in has ended.',
  offline: 'Linear is unavailable.', busy: 'Linear is busy.',
  'not-found': 'The Linear item was not found.', 'not-allowed': 'Linear did not allow this.',
  'workspace-changed': 'The project’s Linear workspace has changed.',
  conflict: 'The Linear item changed before this request could finish.',
  'upload-pending': 'Linear has not confirmed the uploaded file.',
  'not-connected': 'This project has no Linear workspace.',
  invalid: 'The Linear request is invalid.', 'linear-error': 'Linear could not complete the request.'
};

class LinearError extends Error {
  constructor(kind, details = {}) {
    super(MESSAGES[kind] || MESSAGES['linear-error']);
    this.name = 'LinearError';
    this.kind = kind;
    for (const key of ['sent', 'server', 'answered', 'retry_at', 'oauth', 'unauthorized', 'renewed']) {
      if (Object.hasOwn(details, key)) this[key] = details[key];
    }
  }
}

function testBaseUrl(env) {
  try {
    const value = env.WHEELCHAIR_LINEAR_TEST_URL;
    if (typeof value !== 'string' || !/^http:\/\/127\.0\.0\.1(?=[:/?#]|$)/.test(value)) return null;
    const url = new URL(value);
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}

function graphKind(errors) {
  const kinds = [];
  for (const error of errors) for (const value of [error?.extensions?.code, error?.extensions?.type, error?.type]) {
    const code = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (['AUTHENTICATIONERROR', 'UNAUTHENTICATED', 'AUTHENTICATIONREQUIRED', 'AUTHENTICATION'].includes(code)) kinds.push('auth');
    else if (code === 'RATELIMITED' || code === 'RATELIMIT') kinds.push('busy');
    else if (['FORBIDDEN', 'FORBIDDENERROR', 'NOTAUTHORIZED', 'PERMISSIONDENIED'].includes(code)) kinds.push('not-allowed');
    else if (['INPUTERROR', 'BADUSERINPUT', 'INVALIDINPUT', 'VALIDATIONERROR', 'INVALIDINPUTERROR'].includes(code)) kinds.push('invalid');
    else if (['NOTFOUND', 'ENTITYNOTFOUND', 'ENTITYNOTFOUNDERROR'].includes(code)) kinds.push('not-found');
  }
  return kinds.includes('busy') ? 'busy' : kinds.includes('auth') ? 'auth' : kinds[0] || 'linear-error';
}

class LinearClient {
  constructor({ baseUrl = null, now = Date.now, timeoutMs = 15000, fetch = globalThis.fetch, onSuccess = () => {}, onUnavailable = () => {} } = {}) {
    this.baseUrl = baseUrl;
    this.now = now;
    this.timeoutMs = timeoutMs;
    this.fetch = fetch;
    this.onSuccess = onSuccess;
    this.onUnavailable = onUnavailable;
    this.lastSuccessAt = null;
    this.active = 0;
    this.waiters = [];
    this.controllers = new Set();
    this.until = 0;
    this.closed = false;
    this.signin = null;
  }
  useSignin(signin) { this.signin = signin; }
  pausedUntil() { return this.until > this.now() ? this.until : null; }
  restorePause(until) { this.until = Math.max(this.until, until); }
  unavailable() {
    if (this.closed) return new LinearError('offline', { sent: false });
    if (this.pausedUntil()) return new LinearError('busy', { retry_at: this.until, sent: false });
    return null;
  }
  async place() {
    const error = this.unavailable();
    if (error) throw error;
    if (this.active < 4) { this.active++; return; }
    await new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
  release() {
    this.active--;
    const waiter = this.waiters.shift();
    if (waiter) { this.active++; waiter.resolve(); }
  }
  rejectWaiters(error) {
    for (const waiter of this.waiters.splice(0)) waiter.reject(new LinearError(error.kind, { sent: error.sent, ...(error.retry_at ? { retry_at: error.retry_at } : {}) }));
  }
  pause(header) {
    const seconds = header !== null && /^\s*\d+(?:\.\d+)?\s*$/.test(header) ? Number(header) * 1000 : NaN;
    const date = header ? Date.parse(header) : NaN;
    const until = Number.isFinite(seconds) ? this.now() + seconds : Number.isFinite(date) ? date : this.now() + 60000;
    this.restorePause(until);
    const error = new LinearError('busy', { retry_at: this.until, sent: false });
    this.rejectWaiters(error);
    return error;
  }
  url(path, authorize = false) { return new URL(path, this.baseUrl || (authorize ? 'https://linear.app' : 'https://api.linear.app')).href; }
  authorizeUrl(params) {
    const url = new URL(this.url('/oauth/authorize', true));
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url.href;
  }
  async request(path, options, { revoke = false, graphql = false, check, beforeSend, nested = false, receive, asset = false } = {}) {
    if (revoke) { if (this.closed) throw new LinearError('offline', { sent: false }); }
    else if (!nested) {
      await this.place();
      const error = this.unavailable();
      if (error) { this.release(); throw error; }
    }
    const controller = new AbortController();
    this.controllers.add(controller);
    let timer;
    let response;
    try {
      if (check && !check()) throw new LinearError('workspace-changed', { sent: false });
      if (beforeSend) {
        try { await beforeSend(); }
        catch (error) { throw new LinearError(error.kind || 'linear-error', { sent: false, retry_at: error.retry_at, server: error.server, unauthorized: error.unauthorized }); }
        if (check && !check()) throw new LinearError('workspace-changed', { sent: false });
        const error = this.unavailable();
        if (error) throw error;
      }
      timer = setTimeout(() => controller.abort(), revoke ? 5000 : this.timeoutMs);
      response = await this.fetch(this.url(path), { ...options, redirect: 'manual', signal: controller.signal });
      if (response.status === 429) throw this.pause(response.headers.get('retry-after'));
      if (response.status >= 500) throw new LinearError('offline', { sent: true, server: true });
      if (response.status >= 300 && response.status < 400) throw new LinearError('linear-error', { sent: true });
      if (asset) return await this.assetResponse(response, receive, options.method);
      const text = await response.text();
      let body;
      try { body = JSON.parse(text); } catch {
        if (revoke && response.ok && !text) return null;
        throw new LinearError('linear-error', { sent: true, ...(response.status === 401 ? { unauthorized: true } : {}) });
      }
      const oauth = ['invalid_grant', 'invalid_client'].includes(body?.error) ? body.error : null;
      if (response.status === 401 && !oauth) throw new LinearError('linear-error', { sent: true, unauthorized: true });
      if (graphql && Array.isArray(body?.errors) && body.errors.length) {
        const kind = graphKind(body.errors);
        if (kind === 'busy') throw this.pause(response.headers.get('retry-after'));
        throw new LinearError(kind === 'auth' ? 'linear-error' : kind, { sent: true, ...(kind === 'auth' ? { unauthorized: true } : {}) });
      }
      if (!response.ok) throw new LinearError('linear-error', { sent: true, ...(oauth ? { oauth } : {}) });
      if (graphql && (!body?.data || typeof body.data !== 'object' || Array.isArray(body.data))) throw new LinearError('linear-error', { sent: true });
      return graphql ? body.data : body;
    } catch (error) {
      if (error instanceof LinearError) throw error;
      const code = error?.cause?.code;
      const unsent = !response && !controller.signal.aborted && ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code);
      throw new LinearError('offline', { sent: !unsent });
    } finally {
      if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
      clearTimeout(timer);
      this.controllers.delete(controller);
      if (!revoke && !nested) this.release();
    }
  }

  assetResponse(response, receive, method) {
    const kinds = { 401: 'linear-error', 403: 'not-allowed', 404: 'not-found', 413: 'invalid' };
    if (!response.ok) throw new LinearError(kinds[response.status] || 'linear-error', { sent: true, unauthorized: method === 'GET' && response.status === 401 });
    return receive?.(response);
  }
  async queryWith(accessToken, name, document, variables = {}, { check, beforeSend, nested } = {}) {
    return this.request('/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ operationName: name, query: document, variables }) }, { graphql: true, check, nested, beforeSend: this.preflight(accessToken, check, beforeSend) });
  }
  preflight(token, check, beforeSend) {
    if (!beforeSend) return undefined;
    // The guard reads while the caller holds a slot. It cannot wait for another slot.
    return () => beforeSend((name, document, variables) => this.queryWith(token, name, document, variables, { check, nested: true }));
  }
  async putAsset(url, headers, body, { check, beforeSend }) {
    return this.authorized(token => this.request(url, { method: 'PUT', headers, body }, { asset: true, check, beforeSend: this.preflight(token, check, beforeSend) }), { noResendAfterRenewal: true });
  }
  async getAsset(url, receive, { check }) {
    return this.authorized(token => this.request(url, { method: 'GET', headers: { authorization: `Bearer ${token}` } }, { asset: true, check, receive }));
  }
  async query(name, document, variables = {}, { check, beforeSend, ...renewal } = {}) {
    return this.authorized(token => this.queryWith(token, name, document, variables, { check, beforeSend }), renewal);
  }
  async authorized(run, { noResendAfterRenewal = false, alreadyRenewed = false } = {}) {
    try {
      const unavailable = this.unavailable();
      if (unavailable) throw unavailable;
      if (!this.signin) throw new LinearError('signed-out');
      let token = await this.signin.accessToken();
      let result;
      try { result = await run(token); }
      catch (error) {
        if (!(error instanceof LinearError) || !error.unauthorized) throw error;
        if (alreadyRenewed) await this.signin.rejected(token, { final: true });
        token = await this.signin.rejected(token);
        if (noResendAfterRenewal) throw new LinearError('linear-error', { sent: false, renewed: true });
        try { result = await run(token); }
        catch (retryError) {
          if (retryError instanceof LinearError && retryError.unauthorized) { await this.signin.rejected(token, { final: true }); throw retryError; }
          throw retryError;
        }
      }
      this.lastSuccessAt = this.now();
      this.onSuccess();
      return result;
    } catch (error) {
      if (error.kind === 'offline') this.onUnavailable(error);
      throw error;
    }
  }

  async token(input) {
    const body = await this.request('/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(input).toString() });
    if (typeof body?.access_token !== 'string' || typeof body.refresh_token !== 'string' || typeof body.expires_in !== 'number' || typeof body.scope !== 'string') throw new LinearError('linear-error', { sent: true });
    return { access_token: body.access_token, refresh_token: body.refresh_token, expires_in: body.expires_in, scope: body.scope };
  }
  exchangeCode(input) { return this.token({ grant_type: 'authorization_code', ...input }); }
  async refresh(input) {
    const result = await this.token({ grant_type: 'refresh_token', ...input });
    this.onSuccess();
    return result;
  }
  revoke({ access_token }) { return this.request('/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: access_token }).toString() }, { revoke: true }); }
  close() {
    this.closed = true;
    this.rejectWaiters(new LinearError('offline', { sent: false }));
    for (const controller of this.controllers) controller.abort();
  }
}

module.exports = { LinearClient, LinearError, testBaseUrl };
