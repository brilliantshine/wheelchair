'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const crypto = require('node:crypto');
const { fork, spawn } = require('node:child_process');
const { Journal, identity, digest, version } = require('./journal');
const { Runtime } = require('./protocol');
const connectors = require('../../../connectors');

const MAX = 1024 * 1024;

function lines(stream, onLine, fail) {
  let partial = Buffer.alloc(0);
  stream.on('error', fail);
  stream.on('data', chunk => {
    try {
      const buffer = partial.length ? Buffer.concat([partial, chunk]) : chunk;
      let start = 0, end;
      while ((end = buffer.indexOf(10, start)) !== -1) {
        if (end - start > MAX) throw Error('oversized line');
        onLine(JSON.parse(buffer.toString('utf8', start, end)));
        start = end + 1;
      }
      partial = buffer.subarray(start);
      if (partial.length > MAX) throw Error('oversized line');
    } catch { stream.destroy(); fail(); }
  });
}

function call(handle, command, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const frame = JSON.stringify({ launch: handle.launch, key: handle.key, command }) + '\n';
    if (Buffer.byteLength(frame) > MAX) throw Error('oversized request');
    const socket = net.connect(handle.socket, () => socket.write(frame));
    const fail = () => { socket.destroy(); reject(Error('runner unavailable')); };
    socket.setTimeout(timeout, fail);
    socket.on('close', fail);
    lines(socket, reply => {
      if (reply.error) reject(Error(reply.error));
      else resolve(reply.value);
      socket.destroy();
    }, fail);
  });
}

// No argv or environment copy of the runner key. The private descriptor lets a
// replacement machine service reconnect without inheriting the original pipes.
function launch(root, config) {
  const launch = identity(config);
  if (config.version !== version) throw Error('unsupported runner protocol');
  const factory = connectors.machine(config.cli).native;
  if (!factory) throw Error('unsupported connector');
  factory(config); // reject incompatible configurations before claiming the launch
  const directory = path.join(path.resolve(root), digest(launch.name));
  if (fs.existsSync(directory)) throw Object.assign(Error('launch already exists'), { code: 'EEXIST' });
  const staging = fs.mkdtempSync(path.join(root, '.launch-'));
  const socketDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wc-'));
  const handle = { launch, thread: config.thread, account: config.account, cli: config.cli, directory, socket: path.join(socketDir, 'rpc'), key: crypto.randomBytes(32).toString('hex') };
  try {
    fs.writeFileSync(path.join(staging, 'owner.json'), JSON.stringify(handle), { mode: 0o600, flag: 'wx', flush: true });
    // Atomic publication. A competing owner always has a nonempty directory.
    fs.renameSync(staging, directory);
    const fd = fs.openSync(root, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.rmdirSync(socketDir);
    throw error;
  }
  const runner = fork(__filename, [], { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], env: {} });
  runner.on('error', () => { /* no ownership proof: inspect reports unknown */ });
  runner.send({ handle, config }, () => { if (runner.connected) runner.disconnect(); });
  runner.unref();
  return handle;
}

function reconnect(root, expected) {
  const directory = path.join(path.resolve(root), digest(expected.name));
  const handle = JSON.parse(fs.readFileSync(path.join(directory, 'owner.json'), 'utf8'));
  if (expected.version !== version || handle.directory !== directory || digest(identity(expected)) !== digest(handle.launch)) throw Error('stale launch');
  return handle;
}

function serve({ handle, config }) {
  const journal = new Journal(handle.directory, handle.launch);
  const adapter = connectors.machine(config.cli).native(config);
  const controls = new AbortController();
  const context = config.agentTools ? new (require('./context').Context)(handle.directory, journal) : null;
  const agentTool = context ? require('./tools').create(config, journal, controls.signal, context) : null;
  const child = spawn(adapter.argv[0], adapter.argv.slice(1), {
    cwd: config.cwd, env: config.env, detached: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  let stopping = false, blocked = false, timer;
  const send = packet => {
    if (blocked || stopping) throw Error('CLI unavailable');
    blocked = !child.stdin.write(JSON.stringify(packet) + '\n');
  };
  const runtime = new Runtime(journal, adapter, send, context);
  const startup = setTimeout(() => {
    if (runtime.work === 'starting') fail();
  }, 10000);
  startup.unref();
  const signal = sig => {
    if (!child.pid) return;
    try { process.kill(-child.pid, sig); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  };
  function stop() {
    if (stopping) return;
    stopping = true;
    controls.abort();
    child.stdin.destroy();
    signal('SIGTERM');
    timer = setTimeout(() => signal('SIGKILL'), 3000);
  }
  const fail = () => {
    if (stopping) return;
    try { journal.append('fault'); } catch { /* a failed journal already fences writes */ }
    stop();
  };
  const server = net.createServer(socket => {
    socket.setTimeout(5000, () => socket.destroy());
    let used = false;
    lines(socket, request => {
      if (used) return;
      used = true;
      try {
        if (request.key !== handle.key || digest(request.launch) !== digest(handle.launch)) throw Error('stale launch');
        const cmd = request.command;
        let value;
        if (cmd.op === 'stop') { stop(); value = { stopping: true }; }
        else {
          if (stopping || blocked && !['inspect', 'receipt', 'turn', 'replay', 'ack'].includes(cmd.op)) throw Error('CLI unavailable');
          value = runtime.command(cmd);
        }
        socket.end(JSON.stringify({ value }) + '\n');
      } catch (error) {
        socket.end(JSON.stringify({ error: journal.failed ? 'journal unavailable' : error.message }) + '\n');
        if (journal.failed) stop();
      }
    }, () => socket.destroy());
  });
  server.maxConnections = 32;
  server.on('error', fail);
  child.stdin.on('drain', () => { blocked = false; });
  child.stdin.on('error', fail);
  child.on('error', fail);
  child.on('close', (code, signalName) => {
    stopping = true;
    controls.abort();
    clearTimeout(startup);
    server.close();
    try {
      const gone = (() => {
        if (!child.pid) return true;
        try { process.kill(-child.pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; }
      })();
      if (gone) clearTimeout(timer);
      journal.append(gone ? 'stopped' : 'exit_unconfirmed', { code, signal: signalName });
    } finally {
      journal.close();
      try { fs.rmdirSync(path.dirname(handle.socket)); } catch {}
    }
  });
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, stop);
  lines(child.stdout, frame => {
    const result = adapter.receive(frame, send, event => runtime.observe(event), agentTool);
    if (result?.then) result.catch(fail);
  }, fail);
  child.once('spawn', () => {
    try {
      journal.append('launched', { pid: child.pid, runner: process.pid, cli: config.cli });
      server.listen(handle.socket);
      adapter.start(send, event => runtime.observe(event));
    } catch { fail(); }
  });
}

if (require.main === module) process.once('message', serve);
module.exports = { launch, reconnect, call };
