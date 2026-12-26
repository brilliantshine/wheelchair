'use strict';

const GODOT_VERSION = '4.6.3';
const GODOT_ARGS = ['--from', `godot-ai==${GODOT_VERSION}`, 'godot-ai', 'attach', '--disable-telemetry'];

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
}, {
  id: 'godot',
  name: 'Godot AI',
  default_server_name: 'godot',
  description: 'Connect agents to the Godot editor to work with your game.',
  setup: {
    text: `Needs Godot 4.7 or newer, and uv. Install the Godot AI ${GODOT_VERSION} add-on in your game, enable it, and turn off Telemetry in its settings. Skip its Configure step. Open the game once, then commit the add-on and the changes Godot made, and keep \`.godot/\` out of git. With Wheelchair in WSL, each agent opens Godot on its own copy; on Mac and Linux, you open each agent's checkout yourself.`,
    link_label: 'Setup instructions',
    link_url: 'https://github.com/hi-godot/godot-ai#readme',
  },
  prep: true,
  machine_location: true,
  entry: null,
  match: { kind: 'stdio', args_include: ['godot-ai', 'attach'] },
  async prepare(ctx, input) {
    const prep = ctx.getUvxPrep('godot', [...GODOT_ARGS.slice(0, -1), '--help'], 'Godot AI');
    const res = await prep(input);
    let message;
    if (res.fetch?.state === 'ready') message = 'Ready';
    if (res.fetch?.state === 'failed') message = "Couldn't fetch it: " + (res.fetch.reason || 'request failed') + '; the first agent will fetch it instead';
    if (res.fetch?.state === 'running') message = 'Getting Godot AI ready on Windows…';
    return { status: 200, body: {
      entry: res.command ? { command: res.command, args: [...GODOT_ARGS] } : null,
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
