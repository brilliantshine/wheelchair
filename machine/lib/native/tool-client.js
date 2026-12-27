'use strict';

// Native providers can start this as an MCP stdio server. Pi imports the same
// client from a local extension. Only a scoped tool key crosses this boundary.
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { available, toolTimeout, refusal, unknown, sessionStartTool } = require('./tools');
function connect(file) {
  const handle = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tools = available(handle.mode, handle.buildRepos, handle.coordinatorShell, handle.commandAccess);
  async function execute(name, args, id = randomUUID()) {
    let result;
    if (!tools.some(t => t.name === name)) result = refusal('The tool is unavailable.');
    else {
      try { result = await require('./runner').call(handle, { op: 'agent', id, name, args }, toolTimeout(name)); }
      catch (error) { result = error.sent ? unknown(sessionStartTool(name)) : refusal('The tool is unavailable.'); }
    }
    if (result && typeof result === 'object' && Array.isArray(result.content)) return { content: result.content };
    return { content: [{ type: 'text', text: result }] };
  }
  return { tools, execute };
}

function serve(client) {
  const send = (id, data) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...data }) + '\n');
  // JSON-RPC IDs can repeat when the provider starts a fresh MCP server.
  // A retry on this connection must reach the runner with the same call ID.
  const connection = randomUUID();
  let running = 0;
  const receive = async ({ id, method, params }) => {
    if (id == null) return;
    if (method === 'initialize') {
      const versions = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
      return send(id, { result: { protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions.at(-1),
        capabilities: { tools: {} }, serverInfo: { name: 'wheelchair', version: '1' } } });
    }
    if (method === 'ping') return send(id, { result: {} });
    if (method === 'tools/list') return send(id, { result: { tools: client.tools } });
    if (method !== 'tools/call') return send(id, { error: { code: -32601, message: 'Unsupported operation' } });
    try {
      if (++running > 4) return send(id, { result: { content: [{ type: 'text', text: refusal('The tool is busy. Try again later.') }] } });
      send(id, { result: await client.execute(params.name, params.arguments || {}, require('./journal').digest([connection, id])) });
    } catch {
      send(id, { result: { isError: true, content: [{ type: 'text', text: 'Wheelchair tool unavailable' }] } });
    } finally { running--; }
  };
  require('./runner').lines(process.stdin, frame => receive(frame).catch(() => process.exit(1)), () => process.exit(1));
}

if (require.main === module) serve(connect(process.argv[2]));
module.exports = { connect };
