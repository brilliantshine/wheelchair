#!/usr/bin/env node
'use strict';

// Runs the installed Codex and Claude Code against a fake provider on 127.0.0.1, at no model cost:
//   1. Codex below 0.172 passes its finish notice as a command argument. With the handoff pointer the
//      notice must arrive and stay small; the old inline text is the control.
//   2. Each tool must hand the model all of `handoff-read`'s output at the full 24 KiB.
// Not part of any suite: node test-support/real-tool-handoff.js. Exits 1 on a failure, 0 on pass or skip.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const handoff = require('../machine/lib/handoff-file');

const root = path.resolve(__dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'wc-real-handoff-'));
const SENTINEL = 'PRIVATE_CONTEXT_SENTINEL';
let failed = false;
const line = (state, name, detail) => { if (state === 'FAIL') failed = true; console.log(`${state} ${name}: ${detail}`); };

// No real home, key or endpoint, and any other host goes to a closed port.
const env = {
  PATH: process.env.PATH, HOME: scratch, NO_COLOR: '1', TMPDIR: scratch,
  CODEX_HOME: path.join(scratch, 'codex'), CLAUDE_CONFIG_DIR: path.join(scratch, 'claude'),
  HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1',
};

function version(cli) {
  try { return execFileSync(cli, ['--version'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}

function run(cli, args, input, extra = {}) {
  return new Promise((resolve) => {
    const child = spawn(cli, args, { cwd: path.join(scratch, 'work'), env: { ...env, ...extra } });
    let output = '';
    child.stdout.on('data', (data) => { output += data; }); child.stderr.on('data', (data) => { output += data; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 40_000);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, output }); });
    child.stdin.end(input);
  });
}

// Answers the first turn with one shell call when `command` is set, and every other turn with "done".
async function provider(command) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (data) => { body += data; });
    request.on('end', () => {
      let input; try { input = JSON.parse(body); } catch { input = null; }
      if (request.method !== 'POST' || !input || !/\/(?:responses|messages)(?:\?|$)/.test(request.url)) { response.writeHead(404); response.end('{}'); return; }
      requests.push(input);
      const events = request.url.includes('/responses') ? openai(input, command, requests) : anthropic(input, command, requests);
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const event of events) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      response.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { requests, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

function openai(input, command, requests) {
  const tools = [...(input.tools || []), ...(input.input || []).flatMap((item) => (item.type === 'additional_tools' ? item.tools : []))]
    .flatMap((tool) => (tool.type === 'namespace' ? tool.tools.map((inner) => ({ ...inner, namespace: tool.name })) : [tool]));
  const answered = (input.input || []).some((item) => /_output$/.test(item.type));
  let item = { type: 'message', role: 'assistant', id: 'msg_1', content: [{ type: 'output_text', text: 'done' }] };
  if (command && !answered) {
    const tool = ['exec_command', 'shell_command', 'shell', 'exec'].map((name) => tools.find((entry) => entry.name === name)).find(Boolean);
    const call = { id: 'fc_1', call_id: 'call_1', name: tool?.name, ...(tool?.namespace ? { namespace: tool.namespace } : {}) };
    if (!tool) requests.noTool = tools.map((entry) => entry.name).join(', ') || 'none';
    // Newer models run commands from a small script instead of calling the shell tool directly.
    else if (tool.type === 'custom') item = { type: 'custom_tool_call', ...call, input: `const result = await tools.exec_command({ cmd: ${JSON.stringify(command)} });\ntext(result.output);` };
    else item = { type: 'function_call', ...call,
      arguments: JSON.stringify(tool.name === 'exec_command' ? { cmd: command } : { command: tool.name === 'shell' ? ['bash', '-lc', command] : command }) };
  }
  const id = `resp_${requests.length}`;
  return [{ type: 'response.created', response: { id } }, { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { id, output: [item], usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } }];
}

function anthropic(input, command) {
  const answered = JSON.stringify(input.messages || []).includes('"tool_result"');
  const call = command && !answered && (input.tools || []).some((tool) => tool.name === 'Bash');
  const block = call ? { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: {} } : { type: 'text', text: '' };
  const delta = call ? { type: 'input_json_delta', partial_json: JSON.stringify({ command, description: 'Read the handoff' }) } : { type: 'text_delta', text: 'done' };
  return [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: input.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: block }, { type: 'content_block_delta', index: 0, delta }, { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }, { type: 'message_stop' },
  ];
}

// Every string a request carries, so text is compared as the model receives it.
function strings(value) {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}

async function main() {
  for (const dir of ['work', 'codex', 'claude']) fs.mkdirSync(path.join(scratch, dir));
  const context = { thread: 'probe', title: 'Probe', slug: 'plan', payload: SENTINEL + 'x'.repeat(1024 * 1024), cards: [],
    recent_messages: Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, text: `message ${i} "quoted" é ${'word '.repeat(60)}` })) };
  const inline = `[wc:init]\n[wc:context succession]\n${JSON.stringify(context)}`;
  const { handoff: saved, essentials } = await handoff.writeHandoff(scratch, 'wc-probe-lead', inline);
  const printed = `${JSON.stringify({ wc_private_handoff: true, essentials }, null, 2)}\n`;
  const printedFile = path.join(scratch, 'printed.json');
  fs.writeFileSync(printedFile, printed);
  console.log(`Context ${Buffer.byteLength(inline)} bytes, pointer ${Buffer.byteLength(saved.prompt)} bytes, handoff-read output ${Buffer.byteLength(printed)} bytes`);
  const carried = (requests) => requests.some((request) => strings(request).some((text) => text.includes(printed.trim())));

  const codex = version('codex');
  if (!codex) line('SKIP', 'Codex', 'not installed');
  else {
    const notify = path.join(scratch, 'notify.js');
    fs.writeFileSync(notify, `const [file, ...args] = process.argv.slice(2);
require('node:fs').writeFileSync(file + '.tmp', JSON.stringify(args)); require('node:fs').renameSync(file + '.tmp', file);\n`);
    const model = execFileSync('bash', [path.join(root, 'codex/model.sh'), 'gpt', 'heavy'], { encoding: 'utf8' }).trim();
    let runs = 0;
    const exec = async (fake, prompt) => {
      const notices = path.join(scratch, `notice-${++runs}.json`);
      const result = await run('codex', ['exec', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '-m', model,
        '-c', 'model_provider="fake"', '-c', `model_providers.fake={name="fake",base_url="${fake.url}/v1",wire_api="responses",env_key="FAKE_KEY"}`,
        '-c', `notify=${JSON.stringify([process.execPath, notify, notices])}`, '-'], prompt, { FAKE_KEY: 'none' });
      // Codex starts the notice as it exits, so it can land a moment later.
      for (let i = 0; i < 30 && !fs.existsSync(notices); i++) await new Promise((resolve) => setTimeout(resolve, 100));
      return { ...result, notice: fs.existsSync(notices) ? JSON.parse(fs.readFileSync(notices, 'utf8')) : null };
    };
    const legacy = /^codex-cli 0\.(\d+)\./.exec(codex);
    if (!legacy || Number(legacy[1]) >= 172) line('SKIP', 'Codex finish notice', `applies below 0.172; ${codex} is installed`);
    else {
      let fake = await provider();
      const short = await exec(fake, saved.prompt);
      const size = short.notice ? Math.max(...short.notice.map((arg) => Buffer.byteLength(arg))) : null;
      const good = size && size < 8192 && short.notice.join('').includes('handoff-read') && !short.notice.join('').includes(SENTINEL);
      line(good ? 'PASS' : 'FAIL', 'Codex finish notice, pointer', size ? `${codex}: largest argument ${size} bytes, no saved state in it` : `never arrived (exit ${short.code})\n${short.output.slice(-1500)}`);
      fake.close();
      fake = await provider();
      // The size first seen to fail; Codex itself refuses input over 1 MiB.
      const long = await exec(fake, `[wc:init]\n[wc:context succession]\n${JSON.stringify({ payload: SENTINEL + 'x'.repeat(172_564) })}`);
      line(fake.requests.length && !long.notice ? 'PASS' : 'FAIL', 'Codex finish notice, old inline text (control)',
        long.notice ? 'arrived, so this Codex does not show the fault' : `turn ran (${fake.requests.length} request), notice never arrived`);
      fake.close();
    }
    const fake = await provider(`cat ${printedFile}`);
    const read = await exec(fake, saved.prompt);
    line(carried(fake.requests) ? 'PASS' : 'FAIL', 'Codex reads the whole output', carried(fake.requests) ? `${Buffer.byteLength(printed)} bytes uncut (${model})`
      : `${fake.requests.length} requests${fake.requests.noTool ? `, tools: ${fake.requests.noTool}` : ''}\n${read.output.slice(-1500)}`);
    fake.close();
  }

  const claude = version('claude');
  if (!claude) line('SKIP', 'Claude Code', 'not installed');
  else {
    const fake = await provider(`cat ${printedFile}`);
    const read = await run('claude', ['-p', '--allowedTools', 'Bash'], saved.prompt, { ANTHROPIC_BASE_URL: fake.url, ANTHROPIC_API_KEY: 'none' });
    line(carried(fake.requests) ? 'PASS' : 'FAIL', 'Claude Code reads the whole output', carried(fake.requests) ? `${claude}: ${Buffer.byteLength(printed)} bytes uncut`
      : `${fake.requests.length} requests\n${read.output.slice(-1500)}`);
    fake.close();
  }
  console.log('UNVERIFIED Antigravity and Kimi: no local endpoint is tried for them here');
}

main().catch((error) => { line('FAIL', 'probe', error.stack); })
  .finally(() => { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 3 }); process.exitCode = failed ? 1 : 0; });
