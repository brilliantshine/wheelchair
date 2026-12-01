'use strict';

const BUILTIN_TOOLS = [{
  id: 'unity',
  name: 'MCP for Unity',
  default_server_name: 'unity',
  description: 'Connect agents to the Unity Editor to work with your project.',
  setup: {
    text: 'Install the Unity package, commit it so every Windows copy has it, and set transport to Stdio (once per Windows user). Each agent opens Unity on its own copy.',
    link_label: 'Setup instructions',
    link_url: 'https://coplaydev.github.io/unity-mcp/getting-started/install',
  },
  prep: true,
  entry: null,
  match: { kind: 'stdio', args_include: ['mcp-for-unity'] },
  async prepare(ctx, input) {
    const unityPrep = ctx.getUnityPrep ? ctx.getUnityPrep() : ctx.unityPrep;
    const res = await unityPrep(input);
    let message;
    if (res.fetch?.state === 'ready') message = 'Ready';
    if (res.fetch?.state === 'failed') message = "Couldn't fetch it: " + (res.fetch.reason || 'request failed') + '; the first agent will fetch it instead';
    if (res.fetch?.state === 'running') message = 'Getting MCP for Unity ready on Windows…';
    return { status: 200, body: {
      entry: res.command ? { command: res.command, args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio'] } : null,
      command: res.command ?? null, message: res.message,
      ...(res.fetch ? { fetch: { ...res.fetch, message } } : {}),
    } };
  },
}];

function listBuiltinTools() {
  return BUILTIN_TOOLS.map(({ prepare, ...descriptor }) => structuredClone(descriptor));
}
function getBuiltinTool(id) {
  return BUILTIN_TOOLS.find(tool => tool.id === id) || null;
}
async function prepareTool(tool, ctx, input) {
  if (!tool.prep) return { status: 200, body: { entry: structuredClone(tool.entry) } };
  return await tool.prepare(ctx, input);
}
async function prepareBuiltinTool(id, ctx, input) {
  if (typeof id !== 'string' || !id) return { status: 400, body: { error: 'id is required' } };
  const tool = BUILTIN_TOOLS.find(item => item.id === id);
  if (!tool) return { status: 404, body: { error: 'unknown built-in tool' } };
  return await prepareTool(tool, ctx, input);
}
module.exports = { listBuiltinTools, getBuiltinTool, prepareBuiltinTool, prepareTool };
