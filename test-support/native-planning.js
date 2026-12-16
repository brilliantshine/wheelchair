'use strict';

// Scripted App Server for the machine and hub planning tests. A drafter
// gets only its pinned snapshot, list, handoff and typed result operation.
module.exports = function install(t, bin) {
  const connector = require('../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const home = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  t.after(() => { if (home !== undefined) process.env.CODEX_HOME = home; });
  require('node:fs').writeFileSync(require('node:path').join(bin, 'codex'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const send = value => console.log(JSON.stringify(value));
const threadId = require('node:crypto').randomUUID();
let turn, report;
function invoke(id, args) {
  send({ id, method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: id,
    tool: 'wheelchair_planning_' + id, arguments: args } });
}
let draft;
const end = () => send({ method: 'turn/completed', params: { threadId, turn: { ...turn, status: 'completed' } } });
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const { method, id, params, result } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') reply({});
  if (method === 'configRequirements/read') reply({ requirements: null });
  if (method === 'config/read') reply({ config: { features: { hooks: false } } });
  if (method === 'hooks/list') reply({ data: [] });
  if (method === 'thread/start') {
    const tools = params.dynamicTools.map(t => t.name);
    draft = tools.includes('wheelchair_planning_result');
    if (draft && (params.sandbox !== 'read-only' || process.env.WHEELCHAIR_SESSION_TOKEN ||
        tools.some(name => !['wheelchair_ack_context','wheelchair_session_list','wheelchair_planning_result'].includes(name)))) process.exit(2);
    reply({ thread: { id: threadId }, model: params.model });
  }
  if (method === 'turn/start') {
    turn = { id: require('node:crypto').randomUUID() };
    send({ method: 'turn/started', params: { threadId, turn } });
    reply({ turn });
    if (!draft) {
      const text = params.input[0].text;
      if (text.startsWith('plan-fixture ')) return invoke('start', { attempt: 'native-draft',
        input_commit: text.slice(13, 53), title: 'Draft', brief: 'Draft it.' });
      const notice = text.match(/planning result ([0-9a-f-]{36})/);
      if (notice) return invoke('read', { id: report = notice[1] });
      return end();
    }
    if (!params.input[0].text.includes('wheelchair_planning_result')) process.exit(3);
    send({ id: 'draft', method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: 'result',
      tool: 'wheelchair_planning_result', arguments: { outcome: 'done', summary: 'Draft', report: 'Synthetic draft' } } });
  }
  if (!method && result?.success) {
    if (id === 'read') {
      if (JSON.parse(result.contentItems[0].text).report !== 'Synthetic draft') process.exit(4);
      return invoke('close', { id: report, as: 'set-aside' });
    }
    if (id === 'close') require('node:fs').writeFileSync(${JSON.stringify(require('node:path').join(bin, 'closed-report'))}, report);
    end();
  }
});`, { mode: 0o755 });
};
