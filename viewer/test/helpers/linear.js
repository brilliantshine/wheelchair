'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

// Project fixture data through the requested selection, as GraphQL does.
function selection(document) {
  const tokens = document.match(/\$?[A-Za-z_][A-Za-z_0-9]*|[{}():!\[\],]/g) || [];
  let i = tokens.indexOf('{');
  function fields() {
    const result = {};
    i++;
    while (i < tokens.length && tokens[i] !== '}') {
      const name = tokens[i++];
      if (tokens[i] === '(') {
        let depth = 0;
        do { if (tokens[i] === '(') depth++; if (tokens[i] === ')') depth--; i++; } while (i < tokens.length && depth);
      }
      result[name] = tokens[i] === '{' ? fields() : true;
    }
    i++;
    return result;
  }
  return i < 0 ? {} : fields();
}
function project(value, fields) {
  if (value == null || fields === true) return value;
  if (Array.isArray(value)) return value.map(item => project(item, fields));
  return Object.fromEntries(Object.entries(fields).filter(([key]) => Object.hasOwn(value, key)).map(([key, child]) => [key, project(value[key], child)]));
}

async function startFakeLinear({ now = Date.now, tokenPrefix = 'invented', clientId = 'invented-client', redirectUris = [] } = {}) {
  let offset = 0, serial = 0, person = { id: crypto.randomUUID(), name: 'Example Person' }, workspace = { id: crypto.randomUUID(), name: 'Example Workspace', urlKey: 'example' };
  let denied = null, echo = false, limitControl = null;
  const clock = () => now() + offset;
  const tokens = new Map(), refreshes = new Map(), codes = new Map(), calls = new Map(), failures = new Map(), drops = new Map(), holds = new Map(), sockets = new Set();
  const data = { people: [], teams: [], projects: [], labels: [], states: [], issues: [], comments: [] };
  const token = () => `${tokenPrefix}-${String(++serial).padStart(12, '0')}`;
  function respond(res, status, body, headers = {}) {
    if (res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  }
  function grant(family = token()) {
    const access = token(), refresh = token();
    tokens.set(access, { expires: clock() + 86399000, valid: true, family });
    refreshes.set(refresh, { validUntil: clock() + 30 * 86400000, valid: true, family });
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 86399, scope: 'read write' };
  }
  const page = (rows, after, size = 50) => {
    const start = after ? Number(after) : 0, slice = rows.slice(start, start + size), end = start + slice.length;
    return { nodes: slice, pageInfo: { hasNextPage: end < rows.length, endCursor: end < rows.length ? String(end) : null } };
  };
  const idMatch = (id, comparator) => !comparator || (comparator.eq === undefined || id === comparator.eq) && (!comparator.in || comparator.in.includes(id));
  function issueNode(row) { return { ...row, labels: page((row.labelIds || []).map(id => ({ id })), null, 20) }; }
  function matches(row, filter = {}) {
    return (!filter.or || filter.or.some(part => matches(row, part))) && idMatch(row.id, filter.id) && (!filter.accessibleTeams || (row.teamIds || []).some(id => idMatch(id, filter.accessibleTeams.some?.id))) && (!filter.issue || idMatch(row.issueId, filter.issue.id)) && (!filter.team || (filter.team.null === true ? !row.team : !!row.team && idMatch(row.team.id, filter.team.id))) && (!filter.project || idMatch(row.project?.id, filter.project.id)) && (!filter.assignee || idMatch(row.assignee?.id, filter.assignee.id)) && (!filter.state || idMatch(row.state?.id, filter.state.id)) && (!filter.updatedAt?.gte || row.updatedAt >= filter.updatedAt.gte);
  }
  function graph(operation, variables) {
    const { filter, after, archived } = variables;
    if (operation === 'Viewer') return { viewer: person, organization: workspace };
    if (operation === 'Issues' || operation === 'Comments') {
      const root = operation.toLowerCase();
      const rows = data[root].filter(row => (archived || !row.archivedAt) && matches(row, filter));
      return { [root]: page(operation === 'Issues' ? rows.map(issueNode) : rows, after) };
    }
    if (operation === 'IssueLabels') {
      const row = data.issues.find(item => item.id === variables.id);
      return { issue: row && { labels: page((row.labelIds || []).map(id => ({ id })), after, 20) } };
    }
    if (operation === 'TeamPeople') {
      const members = data.people.filter(row => (row.teamIds || []).includes(variables.id));
      return { team: data.teams.some(team => team.id === variables.id) ? { members: page(members.map(({ teamIds, ...row }) => row), after, variables.first) } : null };
    }
    const lists = { People: ['people', 'users'], Teams: ['teams', 'teams'], Projects: ['projects', 'projects'], Labels: ['labels', 'issueLabels'], WorkflowStates: ['states', 'workflowStates'] };
    if (lists[operation]) {
      const [source, root] = lists[operation];
      return { [root]: page(data[source].filter(row => matches(row, filter)), after) };
    }
    const mutations = { CreateIssue: ['issues', 'issueCreate', 'issue'], UpdateIssue: ['issues', 'issueUpdate', 'issue'], CreateComment: ['comments', 'commentCreate', 'comment'], UpdateComment: ['comments', 'commentUpdate', 'comment'] };
    if (!mutations[operation]) return null;
    const [source, root, field] = mutations[operation], input = variables.input, create = operation.startsWith('Create');
    let row = data[source].find(item => item.id === (create ? input.id : variables.id));
    if (create && row) return { error: 'INVALID_INPUT' };
    if (!create && !row) return { error: 'ENTITY_NOT_FOUND' };
    const time = new Date(clock()).toISOString();
    if (create) {
      row = source === 'issues' ? { id: input.id, identifier: `EX-${data.issues.length + 1}`, url: 'https://example.invalid/issue', title: '', description: null, priority: 0, team: null, project: null, assignee: null, state: null, labelIds: [], archivedAt: null, createdAt: time } : { id: input.id, issueId: input.issueId, parentId: input.parentId || null, user: person, body: '', createdAt: time, archivedAt: null };
      data[source].push(row);
    }
    for (const [key, value] of Object.entries(input)) {
      const relation = { teamId: 'team', projectId: 'project', assigneeId: 'assignee', stateId: 'state' }[key];
      if (source === 'issues' && relation) row[relation] = value ? { id: value } : null;
      else if (key === 'addedLabelIds') row.labelIds = [...new Set([...row.labelIds, ...value])];
      else if (key === 'removedLabelIds') row.labelIds = row.labelIds.filter(id => !value.includes(id));
      else row[key] = value;
    }
    row.updatedAt = new Date(Math.max(clock(), Date.parse(row.updatedAt || time) + (create ? 0 : 1))).toISOString();
    return { [root]: { success: true, [field]: source === 'issues' ? issueNode(row) : row } };
  }
  async function handle(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let payload = {};
    if (url.pathname === '/graphql') { try { payload = JSON.parse(raw); } catch { const secret = req.headers.authorization || ''; respond(res, 400, echo ? { echo: secret } : {}, echo ? { 'x-echo': secret } : {}); return; } }
    else payload = Object.fromEntries(new URLSearchParams(raw));
    const endpoint = url.pathname.split('/').pop();
    const op = endpoint === 'token' && payload.grant_type === 'refresh_token' ? 'refresh' : endpoint === 'graphql' ? payload.operationName : endpoint;
    const secrets = [req.headers.authorization, payload.refresh_token, payload.code, payload.code_verifier, payload.token].filter(Boolean).join(' ');
    res.linearSecrets = secrets;
    const answer = (status, body, headers = {}) => respond(res, status, echo && (status >= 400 || body?.errors || body?.error) ? { ...body, echo: secrets } : body, { ...headers, ...(echo && (status >= 400 || body?.errors || body?.error) ? { 'x-echo': secrets } : {}) });
    const drop = () => { if (!(drops.get(op) > 0)) return false; drops.set(op, drops.get(op) - 1); res.destroy(); return true; };
    if (!calls.has(op)) calls.set(op, []);
    const call = { method: req.method, url: req.url, headers: req.headers, body: payload };
    calls.get(op).push(call);
    if (op === 'refresh') { if (!calls.has('token')) calls.set('token', []); calls.get('token').push(call); }
    const hold = holds.get(op);
    if (hold) { hold.arrive(); await hold.promise; }
    const failure = failures.get(op);
    if (failure && failure.times-- > 0) {
      const body = failure.body || { errors: [{ extensions: { code: failure.code } }] };
      answer(failure.status || 200, body, failure.headers || {}); return;
    }
    if (limitControl && limitControl.times-- > 0 && op !== 'revoke') { answer(429, {}, limitControl.retryAfter == null ? {} : { 'retry-after': String(limitControl.retryAfter) }); return; }
    if (op === 'authorize') {
      const uri = url.searchParams.get('redirect_uri');
      if (url.searchParams.get('client_id') !== clientId || url.searchParams.get('response_type') !== 'code' || url.searchParams.get('code_challenge_method') !== 'S256') { answer(400, {}); return; }
      if (redirectUris.length && !redirectUris.includes(uri)) { answer(400, {}); return; }
      const target = new URL(uri);
      target.searchParams.set('state', url.searchParams.get('state') || '');
      if (denied) { target.searchParams.set('error', denied); denied = null; }
      else { const code = token(); codes.set(code, { clientId: url.searchParams.get('client_id'), redirect: uri, challenge: url.searchParams.get('code_challenge') }); target.searchParams.set('code', code); }
      res.writeHead(302, { location: target.href }); res.end(); return;
    }
    if (op === 'token' || op === 'refresh') {
      let family;
      if (payload.client_id !== clientId) { answer(400, { error: 'invalid_client' }); return; }
      if (payload.grant_type === 'authorization_code') {
        const code = codes.get(payload.code); codes.delete(payload.code);
        const challenge = crypto.createHash('sha256').update(payload.code_verifier || '').digest('base64url');
        if (!code || code.clientId !== payload.client_id || code.redirect !== payload.redirect_uri || code.challenge !== challenge) { answer(400, { error: 'invalid_grant' }); return; }
      } else if (payload.grant_type === 'refresh_token') {
        const previous = refreshes.get(payload.refresh_token);
        if (!previous?.valid || previous.validUntil < clock()) { answer(400, { error: 'invalid_grant' }); return; }
        previous.validUntil = Math.min(previous.validUntil, clock() + 1800000);
        family = previous.family;
      } else { answer(400, { error: 'invalid_grant' }); return; }
      const result = grant(family); if (!drop()) answer(200, result); return;
    }
    if (op === 'revoke') {
      if (!payload.token) { answer(401, {}); return; }
      const tokenEntry = tokens.get(payload.token) || refreshes.get(payload.token);
      if (!tokenEntry?.valid) { answer(400, {}); return; }
      for (const entry of [...tokens.values(), ...refreshes.values()]) if (entry.family === tokenEntry.family) entry.valid = false;
      if (!drop()) answer(200, { success: true }); return;
    }
    if (url.pathname !== '/graphql') { answer(404, {}); return; }
    const presented = (req.headers.authorization || '').replace(/^Bearer /, '');
    const access = tokens.get(presented);
    if (!access?.valid || access.expires <= clock()) { answer(401, {}); return; }
    const variables = { ...(payload.variables || {}) };
    for (const [key, arg] of [['filter', 'filter'], ['after', 'after'], ['archived', 'includeArchived']]) {
      if (!new RegExp(`\\b${arg}\\s*:\\s*\\$${key}\\b`).test(payload.query || '')) delete variables[key];
    }
    const result = graph(op, variables);
    if (!result) { answer(400, { errors: [{ extensions: { code: 'UNKNOWN' } }] }); return; }
    if (drop()) return;
    answer(200, result.error ? { errors: [{ extensions: { code: result.error } }] } : { data: project(result, selection(payload.query || '')) });
  }
  const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.destroyed) { const secret = res.linearSecrets || req.headers.authorization || ''; respond(res, 500, echo ? { echo: secret } : {}, echo ? { 'x-echo': secret } : {}); } }); });
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`, data, grant,
    advance(ms) { offset += ms; }, identity(p, w) { person = p; workspace = { ...w, urlKey: w.urlKey ?? w.url_key }; },
    dropReplyAfterApplying(op, times = 1) { drops.set(op, times); },
    hold(op) { let arrive, release; const arrived = new Promise(resolve => { arrive = resolve; }); const promise = new Promise(resolve => { release = resolve; }); holds.set(op, { arrive, promise, release }); return { waitUntilHeld: arrived, release() { holds.delete(op); release(); } }; },
    fail(op, options) { failures.set(op, { times: 1, ...options }); }, limit(options) { limitControl = { times: 1, ...options }; },
    echoTokens(value) { echo = value; }, revokeAll() { for (const entry of tokens.values()) entry.valid = false; for (const entry of refreshes.values()) entry.valid = false; },
    denyNext(error) { denied = error; }, requests(op) { return calls.get(op) || []; },
    async close() { for (const hold of holds.values()) hold.release(); holds.clear(); for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); }
  };
}
module.exports = { startFakeLinear };
