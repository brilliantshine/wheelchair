'use strict';

const { LinearError } = require('./client');
const { table, byOperation } = require('./resources');
const PAGE = 'pageInfo { hasNextPage endCursor }';
const ISSUE = `id identifier url title description priority parent { id } team { id } project { id } assignee { id } creator { id } state { id } labels(first: 20) { nodes { id } ${PAGE} } createdAt updatedAt archivedAt trashed`;
const COMMENT = 'id issueId parentId user { id name } body createdAt updatedAt';
const NOTIFICATION = 'id type category user { id } createdAt updatedAt readAt archivedAt ... on IssueNotification { commentId issueId }';
const DOCUMENTS = {
  Viewer: 'query Viewer { viewer { id name } organization { id name urlKey } }',
  Issues: `query Issues($filter: IssueFilter, $after: String, $archived: Boolean) { issues(first: 50, after: $after, filter: $filter, includeArchived: $archived) { nodes { ${ISSUE} } ${PAGE} } }`,
  Comments: `query Comments($filter: CommentFilter, $after: String, $archived: Boolean) { comments(first: 50, after: $after, filter: $filter, includeArchived: $archived) { nodes { ${COMMENT} } ${PAGE} } }`,
  CommentIds: `query CommentIds($filter: CommentFilter, $after: String) { comments(first: 50, after: $after, filter: $filter, includeArchived: true) { nodes { id } ${PAGE} } }`,
  ChangedIssues: `query ChangedIssues($first: Int!, $after: String, $filter: IssueFilter) { issues(first: $first, after: $after, filter: $filter, orderBy: updatedAt, includeArchived: true) { nodes { ${ISSUE} } ${PAGE} } }`,
  ChangedComments: `query ChangedComments($first: Int!, $after: String, $filter: CommentFilter) { comments(first: $first, after: $after, filter: $filter, orderBy: updatedAt, includeArchived: true) { nodes { ${COMMENT} } ${PAGE} } }`,
  MentionNotifications: `query MentionNotifications($first: Int!, $after: String, $filter: NotificationFilter) { notifications(first: $first, after: $after, filter: $filter, orderBy: updatedAt, includeArchived: true) { nodes { ${NOTIFICATION} } ${PAGE} } }`,
  IssueLabels: `query IssueLabels($id: String!, $after: String) { issue(id: $id) { labels(first: 20, after: $after) { nodes { id } ${PAGE} } } }`,
  People: `query People($after: String) { users(first: 50, after: $after) { nodes { id name } ${PAGE} } }`,
  TeamPeople: `query TeamPeople($id: String!, $after: String, $first: Int!) { team(id: $id) { members(first: $first, after: $after) { nodes { id name } ${PAGE} } } }`,
  ProjectTeams: `query ProjectTeams($id: String!, $after: String) { project(id: $id) { teams(first: 50, after: $after) { nodes { id name key } ${PAGE} } } }`,
  CreateIssue: `mutation CreateIssue($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { ${ISSUE} } } }`,
  UpdateIssue: `mutation UpdateIssue($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { ${ISSUE} } } }`,
  CreateComment: `mutation CreateComment($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { ${COMMENT} } } }`,
  UpdateComment: `mutation UpdateComment($id: String!, $input: CommentUpdateInput!) { commentUpdate(id: $id, input: $input) { success comment { ${COMMENT} } } }`
};
const FIELDS = {
  createIssue: { parent_id: 'parentId', id: 'id', team_id: 'teamId', title: 'title', description: 'description', project_id: 'projectId', assignee_id: 'assigneeId', state_id: 'stateId', label_ids: 'labelIds', priority: 'priority' },
  updateIssue: { team_id: 'teamId', title: 'title', description: 'description', project_id: 'projectId', assignee_id: 'assigneeId', state_id: 'stateId', label_ids: 'labelIds', add_label_ids: 'addedLabelIds', remove_label_ids: 'removedLabelIds', priority: 'priority' },
  createComment: { id: 'id', issue_id: 'issueId', parent_id: 'parentId', body: 'body' },
  updateComment: { body: 'body' }
};
function convert(input, fields) {
  const out = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (!Object.hasOwn(fields, key)) throw new LinearError('invalid');
    out[fields[key]] = value;
  }
  return out;
}
function issueFilter(filter = {}) {
  const out = {}, groups = [];
  for (const [key, value] of Object.entries(filter)) {
    if (key === 'ids') out.id = { in: value };
    else if (key === 'identifiers' && Array.isArray(value)) {
      const parsed = value.map(id => typeof id === 'string' && /^([a-z][a-z0-9]*)-(\d+)$/i.exec(id));
      if (parsed.some(match => !match)) throw new LinearError('invalid');
      groups.push({ or: parsed.map(match => ({ number: { eq: Number(match[2]) }, team: { key: { eq: match[1].toUpperCase() } } })) });
    }
    else if (key === 'updated_since') out.updatedAt = { gte: value };
    else if (['team_id', 'project_id', 'assignee_id', 'state_id'].includes(key)) out[key.slice(0, -3)] = { id: { eq: value } };
    else if (key === 'creator_id') out.creator = { id: { eq: value } };
    else if (key === 'mine') groups.push({ or: [{ assignee: { id: { eq: value } } }, { creator: { id: { eq: value } } }] });
    else if (key === 'open' && value === true) groups.push({ state: { type: { nin: ['completed', 'canceled', 'duplicate'] } } });
    else if (key === 'text' && typeof value === 'string') {
      const match = /^([a-z][a-z0-9]*)-(\d+)$/i.exec(value);
      if (match) groups.push({ number: { eq: Number(match[2]) }, team: { key: { eq: match[1].toUpperCase() } } });
      else if (/^\d+$/.test(value)) groups.push({ or: [{ number: { eq: Number(value) } }, { title: { containsIgnoreCase: value } }] });
      else groups.push({ title: { containsIgnoreCase: value } });
    } else throw new LinearError('invalid');
  }
  if (groups.length) out.and = groups;
  return out;
}
function required(value) { if (value == null) throw new LinearError('linear-error', { sent: true }); return value; }
function validId(id) { if (typeof id !== 'string' || !id) throw new LinearError('invalid'); }
function connection(value) {
  if (!value || !Array.isArray(value.nodes) || value.nodes.some(row => !row || typeof row !== 'object') || !value.pageInfo || typeof value.pageInfo.hasNextPage !== 'boolean' || (value.pageInfo.hasNextPage && (typeof value.pageInfo.endCursor !== 'string' || !value.pageInfo.endCursor.trim()))) throw new LinearError('linear-error', { sent: true });
  return value;
}
function next(value) { const page = connection(value).pageInfo; return page.hasNextPage ? page.endCursor : null; }
class LinearReads {
  constructor({ client, isAgentWritten }) { this.client = client; this.isAgentWritten = isAgentWritten; }
  async send(name, variables, options) {
    const spec = Object.values(table).find(row => row.name === name || row.listName === name);
    const data = required(await this.client.query(name, DOCUMENTS[name] || (name === spec?.name ? spec.document : spec?.listDocument), variables, options));
    const roots = { Viewer: ['viewer', 'organization'], Issues: ['issues'], Comments: ['comments'], CommentIds: ['comments'], ChangedIssues: ['issues'], ChangedComments: ['comments'], MentionNotifications: ['notifications'], IssueLabels: ['issue'], People: ['users'], Teams: ['teams'], Projects: ['projects'], Labels: ['issueLabels'], WorkflowStates: ['workflowStates'], CreateIssue: ['issueCreate'], UpdateIssue: ['issueUpdate'], CreateComment: ['commentCreate'], UpdateComment: ['commentUpdate'] };
    for (const root of roots[name] || []) required(data[root]);
    return data;
  }
  identity(data) {
    required(data); const person = required(data.viewer), workspace = required(data.organization);
    if ([person.id, person.name, workspace.id, workspace.name, workspace.urlKey].some(value => typeof value !== 'string' || !value)) throw new LinearError('linear-error', { sent: true });
    return { person: { id: person.id, name: person.name }, workspace: { id: workspace.id, name: workspace.name, url_key: workspace.urlKey } };
  }
  async viewer() { return this.identity(await this.send('Viewer', {})); }
  async viewerWith(token) { return this.identity(await this.client.queryWith(token, 'Viewer', DOCUMENTS.Viewer, {})); }
  async issueRecord(row) {
    required(row);
    const ids = connection(row.labels).nodes.map(label => label.id);
    let cursor = next(row.labels);
    while (cursor) {
      const data = await this.send('IssueLabels', { id: row.id, after: cursor });
      ids.push(...connection(data.issue.labels).nodes.map(label => label.id));
      cursor = next(data.issue.labels);
    }
    return { id: row.id, identifier: row.identifier, url: row.url, title: row.title, description: row.description, priority: row.priority, parent_id: row.parent?.id || null, team_id: row.team?.id || null, project_id: row.project?.id || null, assignee_id: row.assignee?.id || null, creator_id: row.creator?.id || null, state_id: row.state?.id || null, label_ids: ids, created_at: row.createdAt, updated_at: row.updatedAt, archived_at: row.archivedAt, trashed: row.trashed === true, agent_written: this.isAgentWritten(row.description) };
  }
  commentRecord(row) { required(row); return { id: row.id, issue_id: row.issueId, parent_id: row.parentId, author: row.user ? { id: row.user.id, name: row.user.name } : null, body: row.body, created_at: row.createdAt, updated_at: row.updatedAt, agent_written: this.isAgentWritten(row.body) }; }
  notificationRecord(row) {
    required(row);
    return {
      id: row.id,
      type: row.type ?? null,
      category: row.category ?? null,
      comment_id: row.commentId ?? null,
      issue_id: row.issueId ?? null,
      person_id: row.user?.id ?? null,
      created_at: row.createdAt ?? null,
      updated_at: row.updatedAt ?? null,
      read_at: row.readAt ?? null,
      archived_at: row.archivedAt ?? null
    };
  }
  async issues({ filter = {}, after = null, archived = false } = {}) {
    if (archived && !Array.isArray(filter.ids)) throw new LinearError('invalid');
    const data = await this.send('Issues', { filter: issueFilter(filter), after, archived });
    return { items: await Promise.all(connection(data.issues).nodes.map(row => this.issueRecord(row))), next: next(data.issues) };
  }
  async changedIssues({ since = null, after = null, first = 50 } = {}) {
    const data = await this.send('ChangedIssues', { first, after, ...(since === null ? {} : { filter: { updatedAt: { gte: since } } }) });
    return { items: await Promise.all(connection(data.issues).nodes.map(row => this.issueRecord(row))), next: next(data.issues) };
  }
  async changedComments({ since = null, after = null, first = 50 } = {}) {
    const data = await this.send('ChangedComments', { first, after, ...(since === null ? {} : { filter: { updatedAt: { gte: since } } }) });
    return { items: connection(data.comments).nodes.map(row => this.commentRecord(row)), next: next(data.comments) };
  }
  async mentionNotifications({ since = null, after = null, first = 50 } = {}) {
    const filter = { type: { eq: 'issueCommentMention' }, ...(since === null ? {} : { updatedAt: { gte: since } }) };
    const data = await this.send('MentionNotifications', { first, after, filter });
    return { items: connection(data.notifications).nodes.map(row => this.notificationRecord(row)), next: next(data.notifications) };
  }
  async commentIds(ids) {
    if (!Array.isArray(ids)) throw new LinearError('invalid');
    for (const id of ids) validId(id);
    const wanted = [...new Set(ids)];
    if (!wanted.length) return [];
    const wantedSet = new Set(wanted);
    const present = new Set();
    for (let offset = 0; offset < wanted.length; offset += 50) {
      const chunk = wanted.slice(offset, offset + 50);
      const seenCursors = new Set();
      let after = null;
      do {
        const data = await this.send('CommentIds', { filter: { id: { in: chunk } }, after });
        const page = connection(data.comments);
        for (const row of page.nodes) {
          if (typeof row.id !== 'string' || !row.id) throw new LinearError('linear-error', { sent: true });
          if (wantedSet.has(row.id)) present.add(row.id);
        }
        const cursor = next(page);
        if (cursor !== null) {
          if (seenCursors.has(cursor)) throw new LinearError('linear-error', { sent: true });
          seenCursors.add(cursor);
        }
        after = cursor;
      } while (after !== null);
    }
    return [...present];
  }
  async issue(id) {
    validId(id);
    const data = await this.send('Issues', { filter: { id: { in: [id] } }, archived: true });
    if (!connection(data.issues).nodes.length) throw new LinearError('not-found');
    return this.issueRecord(data.issues.nodes[0]);
  }
  async comments({ issueId, after = null } = {}) {
    validId(issueId);
    const data = await this.send('Comments', { filter: { issue: { id: { eq: issueId } } }, after, archived: false });
    return { items: connection(data.comments).nodes.map(row => this.commentRecord(row)), next: next(data.comments) };
  }
  async comment(id) {
    validId(id);
    const data = await this.send('Comments', { filter: { id: { eq: id } }, archived: true });
    if (!connection(data.comments).nodes.length) throw new LinearError('not-found');
    return this.commentRecord(data.comments.nodes[0]);
  }
  async list(name, root, { teamId, after = null } = {}) {
    const filter = !teamId ? undefined : name === 'Teams' ? { id: { eq: teamId } } : name === 'Projects' ? { accessibleTeams: { some: { id: { eq: teamId } } } } : name === 'Labels' ? { or: [{ team: { id: { eq: teamId } } }, { team: { null: true } }] } : { team: { id: { eq: teamId } } };
    const variables = name === 'People' ? { after } : { filter, after };
    const result = (await this.send(name, variables))[root];
    const spec = Object.values(table).find(item => item.list.toLowerCase() === name.toLowerCase());
    const items = connection(result).nodes.map(row => {
      if (spec) return spec.record(row);
      return row;
    });
    return { items, next: next(result) };
  }
  async people({ teamId, after = null } = {}) {
    if (!teamId) return this.list('People', 'users', { after });
    const items = [];
    let cursor = after;
    do {
      const data = await this.send('TeamPeople', { id: teamId, after: cursor, first: Math.min(20, 50 - items.length) });
      if (data.team === null) throw new LinearError('not-found');
      const result = required(required(data.team).members);
      items.push(...connection(result).nodes);
      cursor = next(result);
    } while (cursor && items.length < 50);
    return { items, next: cursor };
  }
  async projectTeams(id, { after = null } = {}) {
    validId(id);
    const data = await this.send('ProjectTeams', { id, after });
    if (!data.project) throw new LinearError('not-found');
    const result = connection(data.project.teams);
    return { items: result.nodes, next: next(result) };
  }
  teams(options) { return this.list('Teams', 'teams', options); }
  projects(options) { return this.list('Projects', 'projects', options); }
  labels(options) { return this.list('Labels', 'issueLabels', options); }
  workflowStates(options) { return this.list('WorkflowStates', 'workflowStates', options); }
  async resource(op, id) {
    validId(id);
    const spec = byOperation(op);
    const data = await this.send(spec.listName, { filter: { id: { eq: id } } });
    const rows = connection(data[spec.listRoot]).nodes;
    if (!rows.length) throw new LinearError('not-found');
    return spec.record(rows[0]);
  }
  async role() {
    try { const data = await this.client.query('Role', 'query Role { viewer { role } }', {}); return data?.viewer?.role ?? null; } catch { return null; }
  }
  async activeIssueCount(max) {
    let after = null, count = 0;
    do {
      const data = await this.client.query('ActiveIssueIds', 'query ActiveIssueIds($after: String) { issues(first: 250, after: $after) { nodes { id } pageInfo { hasNextPage endCursor } } }', { after });
      const page = connection(data?.issues); count += page.nodes.length; after = next(page);
    } while (after && count <= max);
    return count;
  }
  // Raw sends for writes.js; callers must use the durable write queue.
  async write(method, id, input, options) {
    const names = { createIssue: ['CreateIssue', 'issueCreate', 'issue'], updateIssue: ['UpdateIssue', 'issueUpdate', 'issue'], createComment: ['CreateComment', 'commentCreate', 'comment'], updateComment: ['UpdateComment', 'commentUpdate', 'comment'] };
    const spec = byOperation(method);
    const [name, root, field] = spec ? [spec.name, spec.mutation, spec.root] : names[method];
    if (method === 'updateIssue' || method === 'updateComment') validId(id);
    const variables = { input: convert(input, spec ? spec.fields : FIELDS[method]) };
    if (id !== null) variables.id = id;
    const payload = (await this.send(name, variables, options))[root];
    if (!payload?.success || !payload[field]) throw new LinearError('linear-error', { sent: true });
    try { return spec ? spec.record(payload[field]) : field === 'issue' ? await this.issueRecord(payload[field]) : this.commentRecord(payload[field]); }
    catch { throw new LinearError('linear-error', { sent: true }); }
  }
  createIssue(input, options) { return this.write('createIssue', null, input, options); }
  updateIssue(id, input, options) { return this.write('updateIssue', id, input, options); }
  createComment(input, options) { return this.write('createComment', null, input, options); }
  updateComment(id, input, options) { return this.write('updateComment', id, input, options); }
}
module.exports = { LinearReads };
