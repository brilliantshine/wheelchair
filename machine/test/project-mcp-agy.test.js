'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const agy = require('../../connectors/agy/machine.js');

function command(servers, tools = true, name = 'wc-a/b') {
  return agy.command({}, { name }, '/work', { stateDir: '/state', tools, mcp: { names: Object.keys(servers), servers } });
}

test('translates only transport fields into private plugin file descriptions', () => {
  const secret = 'literal-header-secret';
  const result = command({
    web: { type: 'http', url: 'https://example.test', headers: { Authorization: secret }, args: ['${IGNORED}'] },
    local: { command: 'server', args: ['arg'], env: { TOKEN: '${TOKEN}', LITERAL: 'value' }, headers: { X: '${IGNORED}' } },
  });
  const dir = path.join('/state', 'agy-tools', 'wc-a%2Fb');
  const plugin = path.join(dir, '.agents/plugins/wheelchair-project');
  assert.deepEqual(result.argv, ['agy', '--settings', '/state/settings/wc-a/b.json', '--add-dir', dir, '--dangerously-skip-permissions']);
  assert.equal(result.toolFiles.dir, dir);
  assert.deepEqual(result.toolFiles.files.map(file => file.path), [path.join(plugin, 'plugin.json'), path.join(plugin, 'mcp_config.json')]);
  assert.equal(result.toolFiles.files[0].text, JSON.stringify({ name: 'wheelchair-project', version: '1' }, null, 2) + '\n');
  assert.equal(result.toolFiles.files[1].text, JSON.stringify({ mcpServers: {
    web: { type: 'http', url: 'https://example.test', headers: { Authorization: secret } },
    local: { command: 'server', args: ['arg'], env: { LITERAL: 'value' } },
  } }, null, 2) + '\n');
  assert.ok(!JSON.stringify(result.argv).includes(secret));
  assert.ok(!JSON.stringify(result.warnings || []).includes(secret));
  assert.equal(result.warnings, undefined);
  const reviewer = command({ web: { type: 'http', url: 'https://example.test' } }, false);
  assert.equal(reviewer.toolFiles, undefined);
  assert.equal(reviewer.warnings, undefined);
  assert.ok(!reviewer.argv.includes('--add-dir'));
  assert.equal(command({}).toolFiles, undefined);
});

test('skips unsupported entries in precedence order without exposing values', () => {
  const entries = {
    'bad name': { type: 'sse', url: '${SECRET}' },
    stream: { type: 'sse', url: 'https://example.test' },
    duplicate: { type: 'http', url: '${SECRET}', headers: { Token: 'one', token: 'two' } },
    alias: { command: 'x', env: { CHILD: '${PARENT}' } },
    cmd: { command: '${COMMAND}' },
    arg: { command: 'x', args: ['${ARG}'] },
    url: { type: 'http', url: '${URL}' },
    header: { type: 'http', url: 'https://example.test', headers: { X: '${VALUE}' } },
    envkey: { command: 'x', env: { '${KEY}': 'value' } },
    headerkey: { type: 'http', url: 'https://example.test', headers: { '${KEY}': 'value' } },
  };
  const result = command(entries);
  const variable = 'uses ${...} that Antigravity cannot pass through';
  const reasons = ['its name must use only letters, digits, _ and -', 'uses sse, which Antigravity does not support here', 'has the same header twice', ...Array(7).fill(variable)];
  assert.deepEqual(result.warnings, Object.keys(entries).map((name, i) => ({ names: [name], text: `${name === 'bad name' ? '"bad name"' : name}: skipped on Antigravity: ${reasons[i]}` })));
  assert.equal(result.toolFiles, undefined);
  assert.ok(!result.argv.includes('--add-dir'));
  assert.ok(!JSON.stringify(result).includes("project tools aren't supported on Antigravity yet"));
  assert.ok(!JSON.stringify(result.warnings).includes('SECRET'));
  assert.equal(command(entries, false).warnings, undefined);
});

test('skips a reader-marked duplicate header without a plugin', () => {
  const { DUPLICATE_HEADERS } = require('../lib/project-mcp');
  const entry = { type: 'http', url: 'ok', headers: { 'X-Fixture': 'last' }, [DUPLICATE_HEADERS]: true };
  const result = command({ duplicate: entry });
  assert.deepEqual(result.warnings, [{ names: ['duplicate'], text: 'duplicate: skipped on Antigravity: has the same header twice' }]);
  assert.equal(result.toolFiles, undefined);
  assert.ok(!result.argv.includes('--add-dir'));
});

test('folder entries alone create the plugin and are loaded', () => {
  const extraServers = [{ name: 'wheelchair-tools', folder: 'bridge', entry: { type: 'stdio', command: '/node', args: ['/bridge'], env: {} } }, { name: 'server-tool', folder: 'server', entry: { type: 'stdio', command: '/server', args: [], env: {} } }];
  const context = { stateDir: '/state', tools: true };
  const call = c => agy.command({}, { name: 'test' }, '/work', c);
  const result = call({ ...context, extraServers });
  assert.deepEqual(JSON.parse(result.toolFiles.files[1].text).mcpServers, { 'wheelchair-tools': { command: '/node', args: ['/bridge'], env: {}, timeoutSeconds: 260 }, 'server-tool': { command: '/server', args: [], env: {} } });
  assert.deepEqual(result.loaded.map(x => x.name), ['wheelchair-tools', 'server-tool']);
  assert.deepEqual(call({ ...context, extraServers: [] }), call(context));
  assert.deepEqual(call({ ...context, tools: false, extraServers }), call({ ...context, tools: false }));
});

test('launch fix-up supplies argv and falls back on failure, timeout and malformed output', async () => {
  const { makeTempSync } = require('../../test-support/run-dir');
  const dir = makeTempSync('agy-launch-');
  const old = { ...process.env };
  Object.assign(process.env, { WHEELCHAIR_AGY_MODEL_SCRIPT: path.join(__dirname, 'fixtures/agy/model-launch-fake.sh'), WHEELCHAIR_AGY_LAUNCH_TIMEOUT_MS: '1000', WHEELCHAIR_MODELS: path.join(dir, 'models'), WHEELCHAIR_MODELS_CACHE: path.join(dir, 'cache'), WHEELCHAIR_AGY: path.join(dir, 'agy') });
  try {
    for (const [model, effort, expected] of [
      ['gemini-4-hydrogen', 'high', ['--model', 'gemini-4-hydrogen', '--effort', 'high']],
      ['gemini-4-hydrogen', null, ['--model', 'gemini-4-hydrogen']],
      ['gemini-4-hydrogen-low', 'high', ['--model', 'gemini-4-hydrogen', '--effort', 'high']],
      ['fail', 'medium', ['--model', 'fail', '--effort', 'medium']],
      ['stall', 'medium', ['--model', 'stall', '--effort', 'medium']],
      ['malformed', 'medium', ['--model', 'malformed', '--effort', 'medium']],
    ]) {
      const input = { model }, session = { name: 'wc-test', effort };
      const extras = await agy.launchContext({}, input, session);
      const argv = agy.command(input, session, '/work', { stateDir: '/state', ...extras }).argv;
      assert.deepEqual(argv.slice(4), expected, model);
      assert.equal(session.effort, effort);
    }
    const fallback = agy.command({ model: 'raw' }, { name: 'wc-test', effort: 'low' }, '/work', { stateDir: '/state' });
    assert.deepEqual(fallback.argv.slice(4), ['--model', 'raw', '--effort', 'low']);
  } finally { for (const key of Object.keys(process.env)) if (!(key in old)) delete process.env[key]; Object.assign(process.env, old); }
});

test('native Antigravity translates project servers and filters removed names', () => {
  const adapter = require('../../connectors').machine('agy');
  const context = { tools: true, mcp: { names: ['wheelchair', 'web', 'removed'], servers: { wheelchair: { command: 'demo', args: [], env: {} }, web: { type: 'http', url: 'https://example.test', headers: { X: 'literal' } }, removed: { command: 'demo', args: [], env: { GEMINI_KEY: '${GEMINI_KEY}' } } } }, extraServers: [] };
  const result = adapter.nativeServers({}, context, { version: '1.6.4', removed: ['GEMINI_KEY'] });
  assert.deepEqual(result.names, ['project_wheelchair', 'web']);
  assert.deepEqual(result.servers, [{ name: 'project_wheelchair', command: 'demo', args: [], env: [] }, { type: 'http', name: 'web', url: 'https://example.test', headers: [{ name: 'X', value: 'literal' }] }]);
  assert.match(result.warnings[0].text, /GEMINI_KEY/);
  const collision = { tools: true, mcp: { names: ['wheelchair', 'project_wheelchair'], servers: { wheelchair: { command: 'tool' }, project_wheelchair: { command: 'other' } } } };
  const aliases = adapter.nativeServers({}, collision, { version: '1.6.4' });
  assert.deepEqual(aliases.names, ['project_wheelchair_2', 'project_wheelchair']);
  assert.deepEqual(aliases.loaded.map(row => row.name), ['wheelchair', 'project_wheelchair']);
});
