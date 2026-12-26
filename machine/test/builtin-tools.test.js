'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { listBuiltinTools, getBuiltinTool, prepareBuiltinTool, prepareTool } = require('../lib/builtin-tools');

test('catalog exposes fresh JSON-safe Unity metadata', () => {
  const [unity] = listBuiltinTools();
  assert.deepEqual(unity, { id: 'unity', name: 'MCP for Unity', default_server_name: 'unity', description: 'Connect agents to the Unity Editor to work with your project.', setup: { text: 'Install the Unity package, commit it so every Windows copy has it, and set transport to Stdio (once per Windows user). Each agent opens Unity on its own copy.', link_label: 'Setup instructions', link_url: 'https://coplaydev.github.io/unity-mcp/getting-started/install' }, prep: true, entry: null, match: { kind: 'stdio', args_include: ['mcp-for-unity'] } });
  assert.equal(Object.hasOwn(unity, 'prepare'), false);
  unity.match.args_include.push('changed'); unity.setup.text = 'changed';
  assert.equal(getBuiltinTool('unity').match.args_include.length, 1);
  assert.equal(typeof getBuiltinTool('unity').prepare, 'function');
  assert.notEqual(listBuiltinTools()[0].setup.text, 'changed');
  assert.equal(getBuiltinTool('missing'), null);
});
test('preparation validates id', async () => {
  for (const id of [undefined, null, '', 2, {}]) assert.deepEqual(await prepareBuiltinTool(id), { status: 400, body: { error: 'id is required' } });
  assert.deepEqual(await prepareBuiltinTool('missing'), { status: 404, body: { error: 'unknown built-in tool' } });
});
test('Unity preparation adapts shared results and fetch messages', async () => {
  let result = { command: 'uvx' }, calls = 0, received;
  const ctx = { getUnityPrep() { calls++; return async input => { received = input; return result; }; } };
  const input = { path: '/project', poll: false };
  assert.deepEqual(await prepareBuiltinTool('unity', ctx, input), { status: 200, body: { entry: { command: 'uvx', args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio'] }, command: 'uvx', message: undefined } });
  assert.equal(calls, 1); assert.equal(received, input);
  result = { message: 'install uv' };
  assert.deepEqual(await prepareBuiltinTool('unity', ctx, input), { status: 200, body: { entry: null, command: null, message: 'install uv' } });
  for (const [state, reason, message] of [['running', undefined, 'Getting MCP for Unity ready on Windows…'], ['ready', undefined, 'Ready'], ['failed', 'network', "Couldn't fetch it: network; the first agent will fetch it instead"], ['failed', undefined, "Couldn't fetch it: request failed; the first agent will fetch it instead"]]) {
    result = { command: 'uvx', fetch: { state, reason } };
    assert.equal((await prepareBuiltinTool('unity', ctx, input)).body.fetch.message, message);
  }
  assert.equal((await prepareBuiltinTool('unity', { unityPrep: async () => ({ command: 'uvx' }) }, input)).body.command, 'uvx');
});
test('static preparation clones the entry', async () => {
  const tool = { prep: false, entry: { command: 'run', args: ['a'] } };
  const reply = await prepareTool(tool);
  assert.deepEqual(reply, { status: 200, body: { entry: tool.entry } });
  reply.body.entry.args.push('b'); assert.deepEqual(tool.entry.args, ['a']);
});
test('Godot catalog and preparation use the pinned package', async () => {
  const godot = listBuiltinTools().find(item => item.id === 'godot');
  assert.deepEqual(godot, { id: 'godot', name: 'Godot AI', default_server_name: 'godot', description: 'Connect agents to the Godot editor to work with your game.', setup: { text: "Needs Godot 4.7 or newer, and uv. Install the Godot AI 4.6.3 add-on in your game, enable it, and turn off Telemetry in its settings. Skip its Configure step. Open the game once, then commit the add-on and the changes Godot made, and keep `.godot/` out of git. With Wheelchair in WSL, each agent opens Godot on its own copy; on Mac and Linux, you open each agent's checkout yourself.", link_label: 'Setup instructions', link_url: 'https://github.com/hi-godot/godot-ai#readme' }, prep: true, machine_location: true, entry: null, match: { kind: 'stdio', args_include: ['godot-ai', 'attach'] } });
  let config;
  const ctx = { getUvxPrep(...args) { config = args; return async () => ({ command: 'uvx', fetch: { state: 'running' } }); } };
  const result = await prepareBuiltinTool('godot', ctx, {});
  assert.deepEqual(config, ['godot', ['--from', 'godot-ai==4.6.3', 'godot-ai', 'attach', '--help'], 'Godot AI']);
  assert.deepEqual(result.body.entry, { command: 'uvx', args: ['--from', 'godot-ai==4.6.3', 'godot-ai', 'attach', '--disable-telemetry'] });
  assert.equal(result.body.fetch.message, 'Getting Godot AI ready on Windows…');
});
