'use strict';
const { LinearError } = require('./client');
const PAGE = 'pageInfo { hasNextPage endCursor }';
const table = {
  label: { op: 'createLabel', list: 'labels', fields: { id: 'id', name: 'name', color: 'color', team_id: 'teamId' }, required: ['name'], root: 'issueLabel', mutation: 'issueLabelCreate', input: 'IssueLabelCreateInput', selection: 'id name color isGroup team { id }', record: r => ({ id: r.id, name: r.name, color: r.color, team_id: r.team?.id || null, is_group: Boolean(r.isGroup) }) },
  team: { op: 'createTeam', list: 'teams', fields: { id: 'id', name: 'name', key: 'key' }, required: ['name'], root: 'team', mutation: 'teamCreate', input: 'TeamCreateInput', selection: 'id name key', record: r => ({ id: r.id, name: r.name, key: r.key }) },
  state: { op: 'createWorkflowState', list: 'workflowStates', fields: { id: 'id', team_id: 'teamId', name: 'name', type: 'type', color: 'color' }, required: ['team_id', 'name', 'type', 'color'], root: 'workflowState', mutation: 'workflowStateCreate', input: 'WorkflowStateCreateInput', selection: 'id name type position team { id }', record: r => ({ id: r.id, name: r.name, type: r.type, ...(r.position === undefined ? {} : { position: r.position }), team_id: r.team?.id || null }) },
  project: { op: 'createProject', list: 'projects', fields: { id: 'id', name: 'name', team_ids: 'teamIds' }, required: ['name', 'team_ids'], root: 'project', mutation: 'projectCreate', input: 'ProjectCreateInput', selection: 'id name', record: r => ({ id: r.id, name: r.name }) }
};
for (const [resource, spec] of Object.entries(table)) {
  spec.resource = resource;
  spec.name = spec.op[0].toUpperCase() + spec.op.slice(1);
  spec.document = `mutation ${spec.name}($input: ${spec.input}!) { ${spec.mutation}(input: $input) { success ${spec.root} { ${spec.selection} } } }`;
  spec.listName = resource === 'state' ? 'WorkflowStates' : resource === 'label' ? 'Labels' : spec.list[0].toUpperCase() + spec.list.slice(1);
  spec.listRoot = resource === 'label' ? 'issueLabels' : spec.list;
  spec.listDocument = `query ${spec.listName}($filter: ${spec.input.replace('CreateInput', 'Filter')}, $after: String) { ${spec.listRoot}(first: 50, after: $after, filter: $filter) { nodes { ${spec.selection} } ${PAGE} } }`;
}
const byOperation = op => Object.values(table).find(spec => spec.op === op);
function validateResource(resource, input) {
  const spec = table[resource];
  if (!spec || !input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k === 'id' || !Object.hasOwn(spec.fields, k))) throw new LinearError('invalid');
  const out = { ...input };
  if (typeof out.name !== 'string' || !out.name.trim()) throw new LinearError('invalid');
  out.name = out.name.trim();
  if (resource === 'label' && (Array.from(out.name).length > 80 || /[\p{Extended_Pictographic}\p{Emoji_Presentation}\u20e3\ufe0f]/u.test(out.name.replace(/[©®™](?!\ufe0f)/gu, "")))) throw new LinearError('invalid');
  if ((resource === 'label' || resource === 'state') && out.color === undefined) out.color = '#6b7280';
  if (spec.required.some(key => out[key] === undefined)) throw new LinearError('invalid');
  for (const [key, value] of Object.entries(out)) {
    if (key === 'team_ids') { if (!Array.isArray(value) || !value.length || value.some(id => typeof id !== 'string' || !id)) throw new LinearError('invalid'); }
    else if (typeof value !== 'string' || !value.trim()) throw new LinearError('invalid');
  }
  if (out.color !== undefined && !/^#[0-9a-f]{6}$/i.test(out.color)) throw new LinearError('invalid');
  if (resource === 'state' && !['backlog', 'unstarted', 'started', 'completed', 'canceled'].includes(out.type)) throw new LinearError('invalid');
  return out;
}
async function findExisting(handle, resource, input) {
  const spec = table[resource];
  if (!spec || typeof input?.name !== 'string') throw new LinearError('invalid');
  let after = null;
  do {
    const page = await handle[spec.list]({ after });
    const match = page.items.find(row => row.name.trim().toLowerCase() === input.name.trim().toLowerCase() && (resource !== 'label' || !row.is_group && (row.team_id || null) === (input.team_id || null)) && (resource !== 'state' || row.team_id === input.team_id && row.type === input.type));
    if (match) return match;
    after = page.next;
  } while (after);
  return null;
}
async function findById(handle, resource, id) {
  const spec = table[resource];
  if (!spec) throw new LinearError('invalid');
  try { return await handle.resource(spec.op, id); }
  catch (error) { if (error?.kind === 'not-found') return null; throw error; }
}
module.exports = { table, byOperation, validateResource, findExisting, findById };
