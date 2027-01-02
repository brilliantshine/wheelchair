'use strict';

const { appError } = require('../state');
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string' && value.length > 0;
const keys = (value, allowed) => object(value) && Object.keys(value).every(key => allowed.includes(key));
const laneNames = ['active', 'up_next', 'backlog', 'someday'];
function validSettings(input) {
  return keys(input, ['machine', 'project', 'rev', 'on', 'follow', 'lanes', 'new_issues', 'new_issues_team']) &&
    string(input.machine) && string(input.project) && Number.isSafeInteger(input.rev) && input.rev >= 0 &&
    typeof input.on === 'boolean' && (input.follow === null || keys(input.follow, ['kind', 'id']) &&
    ['team', 'project'].includes(input.follow.kind) && string(input.follow.id)) &&
    (input.new_issues === undefined || typeof input.new_issues === 'boolean') &&
    (input.new_issues_team === undefined || string(input.new_issues_team)) &&
    (input.lanes === undefined || object(input.lanes) && Object.values(input.lanes).every(map =>
      keys(map, laneNames) && laneNames.every(name => Object.hasOwn(map, name) && (map[name] === null || string(map[name])))));
}
async function senderHandoff(hub, method, url, body) {
  if (method === 'GET') {
    const params = [...url.searchParams];
    if (params.length !== 1 || params[0][0] !== 'thread' || !string(params[0][1])) throw appError(400, 'Invalid request');
    return hub.linearHandoffs.get(params[0][1]);
  }
  if (method !== 'POST') throw appError(405, 'Method not allowed');
  const actions = ['dismiss', 'reopen', 'take_back', 'preview', 'approve', 'retry', 'undo'];
  if (!keys(body, ['thread', 'action', 'preview_id']) || !string(body.thread) || !actions.includes(body.action) ||
      (body.action === 'approve' ? !string(body.preview_id) : Object.hasOwn(body, 'preview_id'))) throw appError(400, 'Invalid request');
  return hub.linearHandoffs.act(body.thread, body.action, body.preview_id);
}
async function dispatch(hub, request, response, url, bits, body, send) {
  const action = bits[1], method = request.method;
  if (bits.length === 2 && action === 'handoff') return send(response, 200, await senderHandoff(hub, method, url, body));
  if (method === 'GET') {
    const allowed = ['machine', 'project', ...(action === 'issues' && bits.length === 2 ? ['text'] : []), ...(action === 'people' ? ['issue'] : []), ...(action === 'settings' && bits.length === 2 ? ['read'] : [])];
    if ([...url.searchParams.keys()].some(key => !allowed.includes(key)) || !string(url.searchParams.get('machine')) || !string(url.searchParams.get('project'))) throw appError(400, 'Invalid request');
    const input = { machine: url.searchParams.get('machine'), project: url.searchParams.get('project') };
    if (bits.length === 2 && action === 'settings') {
      const reads = url.searchParams.getAll('read');
      if (reads.length > 1 || reads.length === 1 && reads[0] !== '1') throw appError(400, 'Invalid request');
      return send(response, 200, await hub.linearBoard.settings(input, reads.length === 1));
    }
    if (bits.length === 2 && action === 'choices') return send(response, 200, await hub.linearBoard.choices(input));
    if (bits.length === 2 && action === 'issues') return send(response, 200, await hub.linearBoard.search({ ...input, text: url.searchParams.get('text') || '' }));
    if (bits.length === 3 && action === 'issues' && string(bits[2])) return send(response, 200, await hub.linearBoard.oneIssue({ ...input, issue: decodeURIComponent(bits[2]) }));
    if (bits.length === 2 && action === 'people' && string(url.searchParams.get('issue'))) return send(response, 200, await hub.linearBoard.people({ ...input, issue: url.searchParams.get('issue') }));
    throw appError(404, 'Not found');
  }
  if (bits.length !== 2) throw appError(404, 'Not found');
  if (action === 'handoff-pickup' && method === 'POST') {
    const required = ['machine', 'project', 'issue', 'pickup_id'];
    if (!keys(body, [...required, 'check_only']) || !required.every(key => string(body[key])) ||
        !/^[a-f0-9]{64}$/.test(body.pickup_id) || body.check_only !== undefined && typeof body.check_only !== 'boolean') {
      throw appError(400, 'Invalid request');
    }
    return send(response, 200, await hub.linearHandoffs.pickup(body));
  }
  if (action === 'settings' && method === 'PUT') {
    if (!validSettings(body)) throw appError(400, 'Invalid request');
    return send(response, 200, await hub.linearBoard.saveSettings(body));
  }
  if (action === 'assign' && method === 'POST') {
    if (!keys(body, ['machine', 'project', 'issue', 'assignee_id', 'seen']) ||
        !['machine', 'project', 'issue'].every(key => string(body[key])) ||
        !(body.assignee_id === null || string(body.assignee_id))) throw appError(400, 'Invalid request');
    return send(response, 200, await hub.linearBoard.assign(body));
  }
  if (['retry', 'dismiss'].includes(action) && method === 'POST') {
    if (!keys(body, ['machine', 'project', 'issue', 'field']) ||
        !['machine', 'project', 'issue'].every(key => string(body[key])) ||
        !['owner', 'lane', 'category', 'take-on', 'create', 'finish'].includes(body.field)) throw appError(400, 'Invalid request');
    return send(response, 200, await hub.linearBoard[action](body));
  }
  if (action === 'create' && method === 'POST') {
    if (!keys(body, ['machine', 'project', 'thread', 'title', 'description', 'team_id']) ||
        !['machine', 'project', 'thread', 'title'].every(key => string(body[key])) ||
        typeof body.description !== 'string' || body.team_id !== undefined && !string(body.team_id)) throw appError(400, 'Invalid request');
    return send(response, 200, await hub.linearBoard.create(body));
  }
  if (['link', 'unlink'].includes(action) && method === 'POST') {
    const fields = action === 'link' ? ['machine', 'project', 'thread', 'issue'] : ['machine', 'project', 'thread'];
    if (!keys(body, fields) || !fields.every(key => string(body[key]))) throw appError(400, 'Invalid request');
    return send(response, 200, await hub.linearBoard[action](body));
  }
  throw appError(405, 'Method not allowed');
}
async function handle(...args) {
  try { return await dispatch(...args); }
  catch (error) {
    const [, , response, , , , send] = args;
    return require('../linear/route-errors').sendLinearError(error, response, send);
  }
}
async function thread(hub, id, clean, response, send) {
  const value = await clean(await hub.threadSnapshot(id));
  const issue = await hub.linearBoard.issueOf(id);
  return send(response, 200, issue ? { ...value, issue } : value);
}
async function openThread(hub, id, body, clean, response, send) {
  if ((await hub.thread(id)).package_of) throw appError(409, 'the coordinator opens this part');
  const checked = await hub.linearBoard.checkOpen(id, body?.linear);
  if (checked.failure) return send(response, 409, checked.failure);
  const result = await hub.openStub(id, { start_now: body?.start_now, _linear_context: checked });
  return send(response, 200, result.waiting ? { ...result, thread: await clean(result.thread) } : await clean(result));
}
module.exports = { handle, thread, openThread };
