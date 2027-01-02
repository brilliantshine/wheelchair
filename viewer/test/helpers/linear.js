'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

const FRAGMENT_TYPES = {
  MentionNotifications: { 'notifications.nodes': new Set(['IssueNotification']) }
};

// Project fixture data through the requested selection, as GraphQL does.
function selection(document, operation = null) {
  const tokens = document.match(/\.\.\.|\$?[A-Za-z_][A-Za-z_0-9]*|[{}():!\[\],]/g) || [];
  let i = tokens.indexOf('{');
  function fields(parentPath = '', fragmentType = null) {
    const result = {};
    const allowedFragments = operation && FRAGMENT_TYPES[operation]?.[parentPath];
    i++;
    while (i < tokens.length && tokens[i] !== '}') {
      if (tokens[i] === '...') {
        i++;
        if (tokens[i] !== 'on' || !/^[A-Za-z_][A-Za-z_0-9]*$/.test(tokens[i + 1] || '') || tokens[i + 2] !== '{') {
          throw new Error('Invalid inline fragment');
        }
        const typeName = tokens[i + 1];
        if (operation === 'MentionNotifications' && (!allowedFragments || !allowedFragments.has(typeName))) {
          throw new Error(`Invalid fragment type ${typeName}`);
        }
        i += 2;
        Object.assign(result, fields(parentPath, typeName));
        continue;
      }
      const name = tokens[i++];
      if (operation === 'MentionNotifications' && parentPath === 'notifications.nodes' && (name === 'commentId' || name === 'issueId') && fragmentType !== 'IssueNotification') {
        throw new Error(`${name} requires IssueNotification fragment`);
      }
      if (tokens[i] === '(') {
        let depth = 0;
        do { if (tokens[i] === '(') depth++; if (tokens[i] === ')') depth--; i++; } while (i < tokens.length && depth);
      }
      const childPath = parentPath ? `${parentPath}.${name}` : name;
      result[name] = tokens[i] === '{' ? fields(childPath) : true;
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
  let offset = 0, serial = 0, browserWorkspace = null, landingWorkspace = null;
  let denied = null, echo = false, limitControl = null;
  const clock = () => now() + offset;
  const tokens = new Map(), refreshes = new Map(), codes = new Map(), calls = new Map(), failures = new Map(), drops = new Map(), holds = new Map(), sockets = new Set();
  const workspaces = [], history = [], assets = new Map();
  function createWorkspace({ id = crypto.randomUUID(), name, urlKey = name, clientId: app, person = { id: crypto.randomUUID(), name: 'Example Person' } }) {
    const w = { id, name, urlKey, clientId: app, person: { id: person.id || crypto.randomUUID(), name: person.name, ...(person.role ? { role: person.role } : {}) }, data: { people: [], teams: [], projects: [], labels: [], states: [], issues: [], comments: [], notifications: [], attachments: [] }, calls: new Map(), failures: new Map(), drops: new Map(), holds: new Map(), afterHolds: new Map(), limitControl: null, offline: false };
    w.signInAs = p => { w.person = { id: p.id || crypto.randomUUID(), name: p.name }; };
    w.grant = () => grant(w, w.person);
    w.revokeAll = () => revokeAll(w);
    w.hold = op => makeHold(w.holds, op);
    w.holdAfterApplying = op => makeHold(w.afterHolds, op);
    w.fail = (op, options) => w.failures.set(op, { times: 1, ...options });
    w.limit = options => { w.limitControl = { times: 1, ...options }; };
    w.dropReplyAfterApplying = (op, times = 1) => w.drops.set(op, times);
    w.requests = op => w.calls.get(op) || [];
    w.outage = on => { w.offline = on; };
    workspaces.push(w); return w;
  }
  const first = createWorkspace({ name: 'Example Workspace', urlKey: 'example', clientId });
  function revokeAll(w) { for (const entry of [...tokens.values(), ...refreshes.values()]) if (!w || entry.workspace === w) entry.valid = false; }
  function makeHold(map, op) { let arrive, release; const arrived = new Promise(resolve => { arrive = resolve; }); const promise = new Promise(resolve => { release = resolve; }); map.set(op, { arrive, promise, release }); return { waitUntilHeld: arrived, release() { map.delete(op); release(); } }; }
  const token = () => `${tokenPrefix}-${String(++serial).padStart(12, '0')}`;
  function respond(res, status, body, headers = {}) {
    if (res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  }
  function grant(workspace = first, person = workspace.person, family = token(), app = workspace.clientId) {
    const access = token(), refresh = token();
    tokens.set(access, { expires: clock() + 86399000, valid: true, family, workspace, person, app });
    refreshes.set(refresh, { validUntil: clock() + 30 * 86400000, valid: true, family, workspace, person, app });
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 86399, scope: 'read write' };
  }
  const page = (rows, after, size = 50) => {
    const start = after ? Number(after) : 0, slice = rows.slice(start, start + size), end = start + slice.length;
    return { nodes: slice, pageInfo: { hasNextPage: end < rows.length, endCursor: end < rows.length ? String(end) : null } };
  };
  const valueMatch = (value, comparator) => !comparator || (comparator.eq === undefined || value === comparator.eq) && (!comparator.in || comparator.in.includes(value));
  const idMatch = valueMatch;
  function issueNode(row) { return { ...row, trashed: row.trashed === true ? true : null, labels: page((row.labelIds || []).map(id => ({ id })), null, 20) }; }
  const comparators = {
    id: { eq: true, in: true },
    date: { gte: true },
    number: { eq: true },
    title: { containsIgnoreCase: true },
    key: { eq: true },
    type: { nin: true }
  };
  const relation = { id: comparators.id };
  const teamRelation = { id: comparators.id, key: comparators.key, null: true };
  const stateRelation = { id: comparators.id, type: comparators.type };
  const filterTypes = {
    issue: { id: comparators.id, team: teamRelation, project: relation, assignee: relation, creator: relation, state: stateRelation, updatedAt: comparators.date, number: comparators.number, title: comparators.title },
    comment: { id: comparators.id, issue: relation, updatedAt: comparators.date },
    notification: { type: { eq: true, in: true }, createdAt: comparators.date, updatedAt: comparators.date },
    project: { id: comparators.id, accessibleTeams: { some: relation } },
    team: { id: comparators.id },
    label: { id: comparators.id, team: teamRelation },
    state: { id: comparators.id, team: teamRelation }
  };
  function validateFilter(filter = {}, type) {
    const schema = filterTypes[type];
    function check(value, allowed, groups = false) {
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (groups && (key === 'and' || key === 'or')) {
          for (const part of child) check(part, schema, true);
        } else {
          if (!Object.hasOwn(allowed, key)) throw new Error('Unknown filter');
          if (allowed[key] !== true) check(child, allowed[key]);
        }
      }
    }
    check(filter, schema, true);
  }
  function matches(row, filter = {}) {
    const team = row.team && { ...row.team, ...firstTeam(row.team.id) };
    const state = row.state && { ...row.state, ...firstState(row.state.id) };
    return (!filter.and || filter.and.every(part => matches(row, part))) &&
      (!filter.or || filter.or.some(part => matches(row, part))) && idMatch(row.id, filter.id) &&
      (!filter.accessibleTeams || (row.teamIds || []).some(id => idMatch(id, filter.accessibleTeams.some?.id))) &&
      (!filter.issue || idMatch(row.issueId, filter.issue.id)) &&
      (!filter.team || (filter.team.null === true ? !team : !!team && idMatch(team.id, filter.team.id) && (!filter.team.key || team.key === filter.team.key.eq))) &&
      (!filter.project || idMatch(row.project?.id, filter.project.id)) &&
      (!filter.assignee || idMatch(row.assignee?.id, filter.assignee.id)) &&
      (!filter.creator || idMatch(row.creator?.id, filter.creator.id)) &&
      (!filter.state || idMatch(state?.id, filter.state.id) && (!filter.state.type?.nin || !filter.state.type.nin.includes(state?.type))) &&
      (!filter.number || row.number === filter.number.eq) &&
      (!filter.type || valueMatch(row.type, filter.type)) &&
      (!filter.createdAt?.gte || row.createdAt >= filter.createdAt.gte) &&
      (!filter.title || (row.title || '').toLowerCase().includes(filter.title.containsIgnoreCase.toLowerCase())) &&
      (!filter.updatedAt?.gte || row.updatedAt >= filter.updatedAt.gte);
  }
  let activeData;
  function firstTeam(id) { return activeData.teams.find(team => team.id === id); }
  function firstState(id) { return activeData.states.find(state => state.id === id); }
  function fileGraph(op, variables, workspace) {
    const { id, first, after, filter, input, filename, size, type } = variables;
    const { issues, attachments } = workspace.data;
    const issue = issues.find(row => row.id === id);
    if (op === 'FileIssueAssignee') return issue ? { issue: { id, assignee: issue.assignee || null } } : { error: 'ENTITY_NOT_FOUND' };
    if (op === 'FileUpload') {
      const key = crypto.randomUUID(), assetUrl = `https://uploads.linear.app/linear-assets/${workspace.id}/${key}`;
      const uploadUrl = `https://storage.googleapis.com/linear-assets/${workspace.id}/${key}?signature=synthetic-${key}`;
      assets.set(new URL(assetUrl).pathname, { workspace, filename, size, type, signature: `synthetic-${key}` });
      return { fileUpload: { success: true, uploadFile: { assetUrl, uploadUrl, size, contentType: type, headers: [{ key: 'x-goog-test', value: 'required' }] } } };
    }
    if (op === 'FileAttachments') return issue ? { issue: { id, attachments: page(attachments.filter(row => row.issue.id === id && (!filter?.url || row.url === filter.url.eq)), after, first) } } : { error: 'ENTITY_NOT_FOUND' };
    if (op === 'FileAttachment') {
      const attachment = attachments.find(row => row.id === id);
      return attachment ? { attachment } : { error: 'ENTITY_NOT_FOUND' };
    }
    const root = { PublishAttachment: 'attachmentCreate', UpdateAttachmentReceipt: 'attachmentUpdate', RemoveAttachment: 'attachmentDelete' }[op];
    if (!root) return null;
    const publishing = op === 'PublishAttachment';
    if (publishing && !issues.some(row => row.id === input.issueId)) return { error: 'ENTITY_NOT_FOUND' };
    let row = attachments.find(item => publishing ? item.issue.id === input.issueId && item.url === input.url : item.id === id);
    if (!publishing && !row) return { error: 'ENTITY_NOT_FOUND' };
    if (op === 'RemoveAttachment') {
      attachments.splice(attachments.indexOf(row), 1);
      return { [root]: { success: true } };
    }
    if (!row) {
      row = { id: workspace.data.nextAttachmentId || input.id, issue: { id: input.issueId }, url: input.url, subtitle: null };
      delete workspace.data.nextAttachmentId;
      attachments.push(row);
    }
    row.title = input.title;
    if (input.subtitle !== undefined) row.subtitle = input.subtitle;
    row.metadata = input.metadata;
    row.updatedAt = new Date(Math.max(clock(), Date.parse(row.updatedAt || 0) + 1)).toISOString();
    return { [root]: { success: true, attachment: row } };
  }
  async function fileStorage(req, res, url) {
    const op = req.method === 'PUT' ? 'AssetPut' : 'AssetGet';
    if (!calls.has(op)) calls.set(op, []);
    const call = { method: req.method, url: req.url, headers: req.headers };
    calls.get(op).push(call);
    const hold = holds.get(op);
    if (hold) { hold.arrive(); await hold.promise; }
    const failure = failures.get(op);
    if (failure && failure.times-- > 0) {
      res.writeHead(failure.status, failure.headers || {});
      res.end(failure.body);
      return;
    }
    const asset = assets.get(url.pathname);
    if (!asset) { res.writeHead(404); res.end(); return; }
    if (op === 'AssetPut') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      call.body = Buffer.concat(chunks);
      if (req.headers.authorization || req.headers.cookie || req.headers['x-goog-test'] !== 'required'
        || req.headers['content-type'] !== asset.type || call.body.length !== asset.size || url.searchParams.get('signature') !== asset.signature) {
        res.writeHead(400); res.end(); return;
      }
      asset.bytes = call.body;
      if (drops.get(op) > 0) { drops.set(op, drops.get(op) - 1); res.destroy(); return; }
      res.writeHead(200); res.end(); return;
    }
    const access = tokens.get((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!access?.valid || access.expires <= clock()) { res.writeHead(401); res.end(); return; }
    if (access.workspace !== asset.workspace) { res.writeHead(403); res.end(); return; }
    if (!asset.bytes) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': asset.type }); res.end(asset.bytes);
  }
  function graph(operation, variables, owner, person, document) {
    const fileResult = fileGraph(operation, variables, owner);
    if (fileResult) return fileResult;
    const data = owner.data, workspace = { id: owner.id, name: owner.name, urlKey: owner.urlKey };
    activeData = data;
    const { filter, after, archived } = variables;
    const filterType = { Issues: 'issue', ChangedIssues: 'issue', Comments: 'comment', CommentIds: 'comment', ChangedComments: 'comment', MentionNotifications: 'notification', Projects: 'project', Teams: 'team', Labels: 'label', WorkflowStates: 'state' }[operation];
    if (filterType) validateFilter(filter, filterType);
    if (operation === 'Viewer') return { viewer: person, organization: workspace };
    if (operation === 'Role') return { viewer: { role: person.role || 'member' } };
    if (operation === 'ActiveIssueIds') return { issues: page(data.issues.filter(row => !row.archivedAt), after, 250) };
    const resources = { Label: ['labels', 'issueLabel', 'issueLabelCreate'], Team: ['teams', 'team', 'teamCreate'], WorkflowState: ['states', 'workflowState', 'workflowStateCreate'], Project: ['projects', 'project', 'projectCreate'] };
    const resource = resources[operation.replace(/^(Lookup|Create)/, '')];
    if (resource && operation.startsWith('Lookup')) return data[resource[0]].find(row => row.id === variables.id) ? { [resource[1]]: data[resource[0]].find(row => row.id === variables.id) } : { error: 'INVALID_INPUT' };
    if (resource && operation.startsWith('Create')) {
      const [source, field, root] = resource, input = variables.input;
      if (data[source].some(row => row.id === input.id)) return { error: 'INVALID_INPUT' };
      const row = { ...input, ...(source === 'teams' && !input.key ? { key: input.name.replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase() || 'TEAM' } : {}), ...(source === 'labels' ? { isGroup: false, team: input.teamId ? { id: input.teamId } : null } : {}), ...(source === 'states' ? { team: { id: input.teamId }, position: data.states.length } : {}) };
      data[source].push(row);
      return { [root]: { success: true, [field]: row } };
    }
    if (operation === 'ChangedIssues' || operation === 'ChangedComments' || operation === 'MentionNotifications') {
      const root = operation === 'ChangedIssues' ? 'issues' : operation === 'ChangedComments' ? 'comments' : 'notifications';
      const argument = name => {
        const match = document.match(new RegExp(`\\b${root}\\s*\\([^)]*\\b${name}\\s*:\\s*(\\$[A-Za-z_][A-Za-z_0-9]*|[A-Za-z_0-9]+)`));
        if (!match) return undefined;
        return match[1].startsWith('$') ? variables[match[1].slice(1)] : match[1];
      };
      const ordered = argument('orderBy') === 'updatedAt';
      const included = argument('includeArchived');
      let rows = data[root].filter(row => (included === true || included === 'true' || !row.archivedAt) && matches(row, filter));
      const compare = (a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      if (ordered) rows = rows.slice().sort(compare);
      if (after) {
        const position = JSON.parse(Buffer.from(after, 'base64url').toString());
        rows = ordered ? rows.filter(row => compare(row, position) > 0) : rows.slice(rows.findIndex(row => row.id === position.id) + 1);
      }
      const size = Number(argument('first') ?? 50), slice = rows.slice(0, size), last = slice.at(-1);
      const endCursor = last && rows.length > slice.length ? Buffer.from(JSON.stringify({ updatedAt: last.updatedAt, id: last.id })).toString('base64url') : null;
      return { [root]: { nodes: root === 'issues' ? slice.map(issueNode) : slice, pageInfo: { hasNextPage: rows.length > slice.length, endCursor } } };
    }
    if (operation === 'Issues' || operation === 'Comments' || operation === 'CommentIds') {
      const root = operation === 'Issues' ? 'issues' : 'comments';
      const includeArchived = operation === 'CommentIds' || archived;
      const rows = data[root].filter(row => (includeArchived || !row.archivedAt) && matches(row, filter));
      return { [root]: page(operation === 'Issues' ? rows.map(issueNode) : rows, after) };
    }
    if (operation === 'IssueLabels') {
      const row = data.issues.find(item => item.id === variables.id);
      return { issue: row && { labels: page((row.labelIds || []).map(id => ({ id })), after, 20) } };
    }
    if (operation === 'ProjectTeams') {
      const project = data.projects.find(row => row.id === variables.id);
      return { project: project ? { teams: page(data.teams.filter(team => (project.teamIds || []).includes(team.id)), after) } : null };
    }
    if (operation === 'TeamPeople') {
      const members = data.people.filter(row => (row.teamIds || []).includes(variables.id));
      return { team: data.teams.some(team => team.id === variables.id) ? { members: page(members.map(({ teamIds, ...row }) => row), after, variables.first) } : null };
    }
    const lists = { People: ['people', 'users'], Teams: ['teams', 'teams'], Projects: ['projects', 'projects'], Labels: ['labels', 'issueLabels'], WorkflowStates: ['states', 'workflowStates'] };
    if (lists[operation]) {
      const [source, root] = lists[operation];
      const rows = data[source].filter(row => matches(row, filter));
      return { [root]: page(operation === 'Labels' ? rows.map(row => ({ isGroup: false, ...row })) : rows, after) };
    }
    const mutations = { CreateIssue: ['issues', 'issueCreate', 'issue'], UpdateIssue: ['issues', 'issueUpdate', 'issue'], CreateComment: ['comments', 'commentCreate', 'comment'], UpdateComment: ['comments', 'commentUpdate', 'comment'] };
    if (!mutations[operation]) return null;
    const [source, root, field] = mutations[operation], input = variables.input, create = operation.startsWith('Create');
    let row = data[source].find(item => item.id === (create ? input.id : variables.id));
    if (create && row) return { error: 'INVALID_INPUT' };
    if (!create && !row) return { error: 'ENTITY_NOT_FOUND' };
    const time = new Date(clock()).toISOString();
    if (create) {
      row = source === 'issues' ? { id: input.id, identifier: `EX-${data.issues.length + 1}`, number: data.issues.length + 1, creator: person, url: 'https://example.invalid/issue', title: '', description: null, priority: 0, team: null, project: null, assignee: null, state: null, labelIds: [], archivedAt: null, createdAt: time } : { id: input.id, issueId: input.issueId, parentId: input.parentId || null, user: person, body: '', createdAt: time, archivedAt: null };
      data[source].push(row);
    }
    // Linear gives an issue its team's default state when none is named.
    if (create && source === 'issues' && !input.stateId) {
      const state = data.states.filter(value => value.team.id === input.teamId).sort((a, b) => a.position - b.position)[0];
      if (state) row.state = { id: state.id };
    }
    for (const [key, value] of Object.entries(input)) {
      const relation = { teamId: 'team', projectId: 'project', assigneeId: 'assignee', stateId: 'state', parentId: 'parent' }[key];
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
    if (url.pathname.startsWith('/linear-assets/')) return fileStorage(req, res, url);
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
    const presented = (req.headers.authorization || '').replace(/^Bearer /, '');
    const owner = op === 'authorize' ? workspaces.find(w => w.clientId === url.searchParams.get('client_id')) : op === 'refresh' ? refreshes.get(payload.refresh_token)?.workspace : op === 'token' ? codes.get(payload.code)?.workspace : op === 'revoke' ? (tokens.get(payload.token) || refreshes.get(payload.token))?.workspace : tokens.get(presented)?.workspace;
    history.push({ op, workspace: owner?.id || null, token: presented || (op === 'revoke' && tokens.has(payload.token) ? payload.token : null) });
    const drop = () => { const map = owner?.drops.get(op) > 0 ? owner.drops : drops; if (!(map.get(op) > 0)) return false; map.set(op, map.get(op) - 1); res.destroy(); return true; };
    if (!calls.has(op)) calls.set(op, []);
    const call = { method: req.method, url: req.url, headers: req.headers, body: payload };
    calls.get(op).push(call);
    if (op === 'refresh') { if (!calls.has('token')) calls.set('token', []); calls.get('token').push(call); }
    if (owner) { if (!owner.calls.has(op)) owner.calls.set(op, []); owner.calls.get(op).push(call); if (op === 'refresh') { if (!owner.calls.has('token')) owner.calls.set('token', []); owner.calls.get('token').push(call); } }
    for (const hold of [holds.get(op), owner?.holds.get(op)]) if (hold) { hold.arrive(); await hold.promise; }
    if (owner?.offline) { answer(503, {}); return; }
    const matches = failure => failure?.times > 0 && (!failure.match || failure.match(payload.variables || {}));
    const localFailure = owner?.failures.get(op), globalFailure = failures.get(op);
    const failure = matches(localFailure) ? localFailure : matches(globalFailure) ? globalFailure : null;
    if (failure) {
      failure.times--;
      const body = failure.body || { errors: [{ extensions: { code: failure.code } }] };
      answer(failure.status || 200, body, failure.headers || {}); return;
    }
    if (limitControl && limitControl.times-- > 0 && op !== 'revoke') { answer(429, {}, limitControl.retryAfter == null ? {} : { 'retry-after': String(limitControl.retryAfter) }); return; }
    if (owner?.limitControl && owner.limitControl.times-- > 0 && op !== 'revoke') { answer(429, {}, owner.limitControl.retryAfter == null ? {} : { 'retry-after': String(owner.limitControl.retryAfter) }); return; }
    if (op === 'authorize') {
      const uri = url.searchParams.get('redirect_uri');
      if (!owner || url.searchParams.get('response_type') !== 'code' || url.searchParams.get('code_challenge_method') !== 'S256') { answer(400, {}); return; }
      if (redirectUris.length && !redirectUris.includes(uri)) { answer(400, {}); return; }
      if (browserWorkspace && browserWorkspace !== owner && !landingWorkspace) { browserWorkspace = null; res.writeHead(400, { 'content-type': 'text/html' }); res.end('<html><body>App unavailable in this workspace</body></html>'); return; }
      const approved = landingWorkspace || browserWorkspace || owner; landingWorkspace = null; browserWorkspace = null;
      const target = new URL(uri);
      target.searchParams.set('state', url.searchParams.get('state') || '');
      if (denied) { target.searchParams.set('error', denied); denied = null; }
      else { const code = token(); codes.set(code, { clientId: url.searchParams.get('client_id'), redirect: uri, challenge: url.searchParams.get('code_challenge'), workspace: approved, person: { ...approved.person } }); target.searchParams.set('code', code); }
      res.writeHead(302, { location: target.href }); res.end(); return;
    }
    if (op === 'token' || op === 'refresh') {
      let family, targetWorkspace, targetPerson;
      if (!workspaces.some(w => w.clientId === payload.client_id)) { answer(400, { error: 'invalid_client' }); return; }
      if (payload.grant_type === 'authorization_code') {
        const code = codes.get(payload.code); codes.delete(payload.code);
        const challenge = crypto.createHash('sha256').update(payload.code_verifier || '').digest('base64url');
        if (!code || code.clientId !== payload.client_id || code.redirect !== payload.redirect_uri || code.challenge !== challenge) { answer(400, { error: 'invalid_grant' }); return; }
        targetWorkspace = code.workspace; targetPerson = code.person;
      } else if (payload.grant_type === 'refresh_token') {
        const previous = refreshes.get(payload.refresh_token);
        if (!previous?.valid || previous.validUntil < clock() || previous.app !== payload.client_id) { answer(400, { error: 'invalid_grant' }); return; }
        previous.validUntil = Math.min(previous.validUntil, clock() + 1800000);
        family = previous.family; targetWorkspace = previous.workspace; targetPerson = previous.person;
      } else { answer(400, { error: 'invalid_grant' }); return; }
      const result = grant(targetWorkspace, targetPerson, family, payload.client_id); if (!drop()) answer(200, result); return;
    }
    if (op === 'revoke') {
      if (!payload.token) { answer(401, {}); return; }
      const tokenEntry = tokens.get(payload.token) || refreshes.get(payload.token);
      if (!tokenEntry?.valid) { answer(400, {}); return; }
      for (const entry of [...tokens.values(), ...refreshes.values()]) if (entry.family === tokenEntry.family) entry.valid = false;
      if (!drop()) answer(200, { success: true }); return;
    }
    if (url.pathname !== '/graphql') { answer(404, {}); return; }
    const access = tokens.get(presented);
    if (!access?.valid || access.expires <= clock()) { answer(401, {}); return; }
    const variables = { ...(payload.variables || {}) };
    for (const [key, arg] of [['filter', 'filter'], ['after', 'after'], ['archived', 'includeArchived']]) {
      if (!new RegExp(`\\b${arg}\\s*:\\s*\\$${key}\\b`).test(payload.query || '')) delete variables[key];
    }
    let selected;
    try { selected = selection(payload.query || '', op); } catch (error) {
      answer(400, { errors: [{ message: error.message, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] });
      return;
    }
    const result = graph(op, variables, access.workspace, access.person, payload.query || '');
    if (!result) { answer(400, { errors: [{ extensions: { code: 'UNKNOWN' } }] }); return; }
    const afterHold = owner?.afterHolds.get(op);
    if (afterHold) { afterHold.arrive(); await afterHold.promise; }
    if (drop()) return;
    answer(200, result.error ? { errors: [{ extensions: { code: result.error } }] } : { data: project(result, selected) });
  }
  const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.destroyed) { const secret = res.linearSecrets || req.headers.authorization || ''; respond(res, 500, echo ? { echo: secret } : {}, echo ? { 'x-echo': secret } : {}); } }); });
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`, data: first.data, grant: () => grant(first, first.person),
    workspace: createWorkspace, approveIn(w) { browserWorkspace = w; }, landIn(w) { landingWorkspace = w; }, allRequests() { return history; },
    advance(ms) { offset += ms; }, identity(p, w) { first.person = p; for (const entry of [...tokens.values(), ...refreshes.values()]) if (entry.workspace === first) entry.person = p; Object.assign(first, { id: w.id, name: w.name, urlKey: w.urlKey ?? w.url_key }); },
    dropReplyAfterApplying(op, times = 1) { drops.set(op, times); },
    hold(op) { return makeHold(holds, op); },
    fail(op, options) { failures.set(op, { times: 1, ...options }); }, limit(options) { limitControl = { times: 1, ...options }; },
    echoTokens(value) { echo = value; }, revokeAll() { revokeAll(); },
    denyNext(error) { denied = error; }, requests(op) { return calls.get(op) || []; },
    async close() { for (const map of [holds, ...workspaces.flatMap(w => [w.holds, w.afterHolds])]) { for (const hold of map.values()) hold.release(); map.clear(); } for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); }
  };
}
module.exports = { startFakeLinear };
