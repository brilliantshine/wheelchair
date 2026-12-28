'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { readPersonalTools, mergePersonalTools } = require('../lib/personal-tools');
const profile = cli => require('../../connectors').machine(cli).native.personalServers;

async function write(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
}

test('reads each personal server file and Claude project and worktree entries', async () => {
  const home = await makeTemp('personal-tools-');
  const accountDir = path.join(home, 'account'), kimiHome = path.join(home, 'kimi');
  const entry = { command: 'server', env: { SECRET: 'planted-secret' } };
  const data = { mcpServers: { general: entry }, projects: { '/project': { mcpServers: { project: entry } }, '/worktree': { mcpServers: { worktree: entry } } } };
  await write(path.join(home, '.claude.json'), data);
  await write(path.join(accountDir, '.claude.json'), data);
  await write(path.join(kimiHome, 'mcp.json'), { mcpServers: { general: { transport: 'http', url: 'https://example.test' }, sse: { transport: 'sse', url: 'https://example.test/events' }, inferred: { url: 'https://example.test' } } });
  await write(path.join(home, '.gemini/config/mcp_config.json'), data);
  for (const options of [{ cli: 'claude' }, { cli: 'claude', accountDir }, { cli: 'kimi', kimiHome }, { cli: 'agy' }]) {
    const result = await readPersonalTools({ home, project: '/project', worktree: '/worktree', profile: profile(options.cli), accountDir: options.accountDir, environment: { KIMI_CODE_HOME: options.kimiHome } });
    assert.deepEqual(Object.keys(result.general), options.cli === 'kimi' ? ['general', 'sse', 'inferred'] : ['general']);
    if (options.cli === 'kimi') assert.deepEqual(Object.values(result.general).map(entry => entry.type), ['http', 'sse', 'http']);
    assert.deepEqual(Object.keys(result.project), options.cli === 'claude' ? ['project', 'worktree'] : []);
    assert.deepEqual(result.warnings, []);
  }
});

test('bad personal files and entries name the source without disclosing values', async () => {
  const home = await makeTemp('personal-tools-bad-');
  const file = path.join(home, '.claude.json');
  await write(file, '{planted-secret');
  let result = await readPersonalTools({ profile: profile('claude'), home });
  assert.match(result.warnings[0].text, /\.claude\.json/);
  assert.doesNotMatch(JSON.stringify(result.warnings), /planted-secret/);
  await write(file, { mcpServers: { broken: { command: 1, env: { TOKEN: 'planted-secret' } }, good: { command: 'server' } } });
  result = await readPersonalTools({ profile: profile('claude'), home });
  assert.deepEqual(Object.keys(result.general), ['good']);
  assert.match(result.warnings[0].text, /broken/);
  assert.doesNotMatch(JSON.stringify(result.warnings), /planted-secret/);
  await fs.rm(file);
  await fs.mkdir(file);
  result = await readPersonalTools({ profile: profile('claude'), home });
  assert.match(result.warnings[0].text, /\.claude\.json/);
});

test('personal project entries win over project and general entries, and reserved names stay reserved', () => {
  const entry = command => ({ command });
  const personal = { project: { a: entry('personal-project'), b: entry('personal-project'), wheelchair: entry('bad'), 'wheelchair-tools': entry('bad') },
    general: { a: entry('general'), b: entry('general'), c: entry('general'), 'wheelchair-private-tools': entry('bad') }, warnings: [] };
  const result = mergePersonalTools(personal, { a: entry('project'), c: entry('project'), wheelchair: entry('bad') });
  assert.deepEqual(Object.fromEntries(Object.entries(result.servers).map(([name, value]) => [name, value.command])),
    { a: 'personal-project', b: 'personal-project', c: 'project', wheelchair: 'bad' });
  assert.equal(result.warnings.length, 3);
});

test('ACP carries supported personal transports and names skipped transports without values', () => {
  const { acpPersonalTools } = require('../lib/personal-tools');
  for (const cli of ['kimi', 'agy']) {
    const result = acpPersonalTools({ project: {}, general: {
      local: { command: 'server', args: ['one'], env: { TOKEN: 'fixture-secret' } },
      remote: { type: 'http', url: 'https://example.test', headers: { Authorization: 'fixture-secret' } },
      old: { type: 'sse', url: 'https://example.test/fixture-secret' },
    }, warnings: [] }, profile(cli));
    assert.deepEqual(result.general.local, { name: 'local', command: 'server', args: ['one'], env: [{ name: 'TOKEN', value: 'fixture-secret' }] });
    assert.deepEqual(result.general.remote, { type: 'http', name: 'remote', url: 'https://example.test', headers: [{ name: 'Authorization', value: 'fixture-secret' }] });
    if (cli === 'kimi') {
      assert.deepEqual(result.general.old, { type: 'sse', name: 'old', url: 'https://example.test/fixture-secret', headers: [] });
      assert.deepEqual(result.warnings, []);
    } else {
      assert.equal(result.general.old, undefined);
      assert.match(result.warnings[0].text, /old/);
    }
    assert.doesNotMatch(JSON.stringify(result.warnings), /fixture-secret/);
  }
});

test('every AI that Wheelchair passes personal servers to names its sign-in variables', () => {
  const connectors = require('../../connectors');
  const { removedNames } = require('../lib/tool-preparation');
  const passed = connectors.list().map(m => m.cli).filter(cli => connectors.machine(cli).native?.personalServers);
  assert.deepEqual(passed.sort(), ['agy', 'claude', 'kimi']);
  const names = { agy: 'GEMINI_API_KEY', claude: 'ANTHROPIC_API_KEY', kimi: 'KIMI_API_KEY' };
  for (const cli of passed) assert.deepEqual(removedNames(connectors.machine(cli), { [names[cli]]: 'x', SAFE: 'y' }), [names[cli]]);
});

test('each AI keeps its own remote format, switched-off servers and empty file', async () => {
  const read = async (cli, file, value) => {
    const home = await makeTemp('personal-tools-own-');
    await write(path.join(home, file), value);
    return readPersonalTools({ profile: profile(cli), home, project: '/project', worktree: '/worktree' });
  };
  const files = { claude: '.claude.json', kimi: '.kimi-code/mcp.json', agy: '.gemini/config/mcp_config.json' };
  const url = 'https://example.test';
  for (const [cli, file] of Object.entries(files)) assert.deepEqual((await read(cli, file, '')).warnings, [], cli);

  const agy = await read('agy', files.agy, { mcpServers: { remote: { serverUrl: url }, alias: { url }, off: { serverUrl: url, disabled: true }, on: { command: 'server', disabled: false } } });
  assert.deepEqual(Object.entries(agy.general).map(([name, e]) => [name, e.type, e.url]), [['remote', 'http', url], ['alias', 'http', url], ['on', undefined, undefined]]);
  const kimi = await read('kimi', files.kimi, { mcpServers: { off: { url, enabled: false }, on: { url, enabled: true } } });
  assert.deepEqual(Object.keys(kimi.general), ['on']);
  const claude = await read('claude', files.claude, { mcpServers: { off: { command: 'server' }, on: { type: 'streamable-http', url } },
    projects: { '/project': { disabledMcpServers: ['off'], mcpServers: {} }, '/worktree': { disabledMcpServers: ['own'], mcpServers: { own: { command: 'server' } } }, '/other': { disabledMcpServers: ['on'] } } });
  assert.deepEqual(Object.keys(claude.general), ['on']);
  assert.equal(claude.general.on.type, 'http');
  assert.deepEqual(Object.keys(claude.project), []);
  for (const result of [agy, kimi, claude]) assert.deepEqual(result.warnings, []);
});

test('ACP names and skips a server whose limits or settings it cannot pass', () => {
  const { acpPersonalTools } = require('../lib/personal-tools');
  const settings = { cwd: '/x', enabledTools: ['a'], disabledTools: ['a'], bearerTokenEnvVar: 'planted-secret', authProviderType: 'x', oauth: { clientSecret: 'planted-secret' } };
  for (const [key, value] of Object.entries(settings)) {
    const result = acpPersonalTools({ project: {}, general: { limited: { command: 'server', [key]: value } }, warnings: [] }, profile('kimi'));
    assert.deepEqual(Object.keys(result.general), [], key);
    assert.equal(result.warnings[0].text.includes('limited') && result.warnings[0].text.includes(key), true);
    assert.doesNotMatch(result.warnings[0].text, /planted-secret/);
  }
  assert.deepEqual(Object.keys(acpPersonalTools({ project: {}, general: { open: { command: 'server', disabledTools: [] } }, warnings: [] }, profile('agy')).general), ['open']);
});
