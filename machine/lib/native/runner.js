'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const crypto = require('node:crypto');
const { fork, spawn } = require('node:child_process');
const { signalGroup } = require('../commands');
const { Journal, identity, digest, version } = require('./journal');
const { Runtime } = require('./protocol');
const connectors = require('../../../connectors');

const FAULT_REASONS = Object.freeze(['unexpected thread', 'initialization refused', 'unexpected initialization', 'oversized line', 'CLI unavailable', 'model_unverified', 'unavailable']);

const MAX = 1024 * 1024;
const MAX_MEDIA = 16 * 1024 * 1024;
const MAX_OUTBOUND = 4 * MAX_MEDIA;

function lines(stream, onLine, fail, full = () => false, max = MAX) {
  let partial = Buffer.alloc(0), held = null;
  stream.on('error', fail);
  function consume(chunk) {
    try {
      const buffer = partial.length ? Buffer.concat([partial, chunk]) : chunk;
      let start = 0, end;
      partial = Buffer.alloc(0);
      while ((end = buffer.indexOf(10, start)) !== -1) {
        if (end - start > max) throw Error('oversized line');
        if (full()) {
          stream.pause();
          held = buffer.subarray(start);
          return;
        }
        onLine(JSON.parse(buffer.toString('utf8', start, end)));
        start = end + 1;
      }
      partial = buffer.subarray(start);
      if (partial.length > max) throw Error('oversized line');
    } catch (error) { stream.destroy(); fail(error); }
  }
  stream.on('data', consume);
  return () => {
    if (!held || full() || stream.destroyed) return;
    const next = held;
    held = null;
    consume(next);
    if (!held && !stream.destroyed) stream.resume();
  };
}

function call(handle, command, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const frame = JSON.stringify({ launch: handle.launch, key: handle.key, command }) + '\n';
    if (Buffer.byteLength(frame) > MAX) throw Error('oversized request');
    let sent = false;
    const socket = net.connect(handle.socket, () => { sent = true; socket.write(frame); });
    const fail = () => { socket.destroy(); reject(Object.assign(Error('runner unavailable'), { sent })); };
    socket.setTimeout(timeout, fail);
    socket.on('close', fail);
    lines(socket, reply => {
      if (reply.error) reject(Object.assign(Error(reply.error), { sent }));
      else resolve(reply.value);
      socket.destroy();
    }, fail, () => false, MAX_MEDIA);
  });
}

// No argv or environment copy of the runner key. The private descriptor lets a
// replacement machine service reconnect without inheriting the original pipes.
function launch(root, config, forkRunner = fork) {
  const launch = identity(config);
  if (config.version !== version) throw Error('unsupported runner protocol');
  const factory = connectors.machine(config.cli).native;
  if (!factory) throw Error('unsupported connector');
  factory(config); // reject incompatible configurations before claiming the launch
  const directory = path.join(path.resolve(root), digest(launch.name));
  if (fs.existsSync(directory)) throw Object.assign(Error('launch already exists'), { code: 'EEXIST' });
  const workerCheckout = config.role === 'worker' ? fs.realpathSync(config.cwd) : undefined;
  const verifierCheckout = config.role === 'verifier' && config.buildBinding ? fs.realpathSync(config.cwd) : undefined;
  const staging = fs.mkdtempSync(path.join(root, '.launch-'));
  // Darwin has 104 bytes including the terminator. Truncation can leave
  // a running CLI with an unreachable socket or strip the random suffix.
  const temp = os.tmpdir();
  const base = Buffer.byteLength(path.join(temp, 'wc-XXXXXX', 'rpc')) < 104 ? temp : '/tmp';
  let socketDir;
  try { socketDir = fs.mkdtempSync(path.join(base, 'wc-')); }
  catch (error) { fs.rmdirSync(staging); throw error; }
  const agyTools = connectors.manifest(config.cli)?.nativeRefusalRecovery && config.agentTools
    ? [...require('./tools').available(config.agentTools, config.buildRepos, config.coordinatorShell, config.commandAccess).map(t => t.name),
      ...(factory.ownTools?.(config.ownAccess === undefined ? config.commandAccess : config.ownAccess) || []),
      ...(config.projectServers ? require('./tools').PROJECT_SERVER_TOOLS : [])] : undefined;
  const handle = { launch, documentBinding: config.documentBinding, workerCheckout, verifierCheckout, buildBinding: config.buildBinding, planningAttempt: config.planningAttempt,
    coordinatorShell: config.coordinatorShell, commandAccess: config.commandAccess, sessionInstructions: config.sessionInstructions, ...(agyTools ? { agyTools } : {}), restartProject: config.restartProject, restartSpecial: config.restartSpecial, restartWorkspace: config.restartWorkspace, role: config.role, roleDigest: config.roleDigest,
    restartAttempt: config.restartAttempt, thread: config.thread, account: config.account, cli: config.cli,
    directory, socket: path.join(socketDir, 'rpc'), key: crypto.randomBytes(32).toString('hex') };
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
  const runner = forkRunner(__filename, [], { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [], env: {} });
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

// Some native tool hosts outlive their CLI by a few scheduling ticks.
// Preserve the existing kill deadline while waiting for positive group exit.
async function groupGone(pid, wait, probe = process.kill) {
  if (!pid) return true;
  const deadline = Date.now() + wait;
  while (true) {
    try { probe(-pid, 0); } catch (error) { return error.code === 'ESRCH'; }
    if (Date.now() >= deadline) return false;
    await require('node:timers/promises').setTimeout(50);
  }
}

function serve({ handle, config }) {
  let providerAt = Date.now();
  const journal = new Journal(handle.directory, handle.launch);
  // Race retirement in the process that actually starts the CLI. A machine
  // restart before this point must not allow a retired verifier to run.
  if (config.verifierGate) {
    if (config.role !== 'verifier' || !config.buildBinding
        || !require('../verifier-launch-gate').claimGate(config.verifierGate, 'admitted').claimed) {
      journal.append('stopped', { reason: 'launch not admitted' });
      journal.close();
      fs.rmdirSync(path.dirname(handle.socket));
      return;
    }
  }
  const factory = connectors.machine(config.cli).native;
  delete config.toolFile;
  const toolKey = crypto.randomBytes(32).toString('hex');
  let calls = 0, toolDescriptor = null;
  const reports = require('./report');
  if (require('./tools').streamProfile(config) && !factory.pilotLead) {
    const file = path.join(path.dirname(handle.socket), 'tools.json');
    toolDescriptor = JSON.stringify({ launch: handle.launch, socket: handle.socket,
      mode: config.agentTools, buildRepos: config.buildRepos, commandAccess: config.commandAccess, coordinatorShell: config.coordinatorShell, key: toolKey });
    fs.writeFileSync(file, toolDescriptor, { mode: 0o600, flag: 'wx' });
    config.toolFile = file;
    config.env.WHEELCHAIR_TOOL_FILE = file;
  }
  if (reports.roles.includes(config.agentTools) || (reports.roles.includes(config.role)
      && (require('./snapshot').assigned(config) || require('./check').assigned(config)))) {
    config.saveReport = (turn, text) => reports.save(handle.directory, handle.launch, turn, text);
  }
  const permitted = new Set(require('./tools').available(config.agentTools, config.buildRepos, config.coordinatorShell, config.commandAccess).map(t => t.name));
  let adapter = factory(config);
  const controls = new AbortController();
  const context = config.agentTools ? new (require('./context').Context)(handle.directory, journal, !!config.toolFile) : null;
  const fences = new Set();
  let awaitingRole = !!config.idleStart;
  let child, startup, timer, terminal, resumeOutput, manual = false, stopping = false, blocked = false;
  const outbound = [];
  let outboundBytes = 0;
  const flushOutbound = () => {
    if (stopping || !child?.stdin || child.stdin.destroyed) {
      outbound.length = 0;
      outboundBytes = 0;
      return;
    }
    while (outbound.length) {
      const line = outbound.shift();
      outboundBytes -= Buffer.byteLength(line);
      if (!child.stdin.write(line)) {
        blocked = true;
        return;
      }
    }
    blocked = false;
  };
  const send = packet => {
    if (stopping || !child?.stdin || child.stdin.destroyed) throw Error('CLI unavailable');
    const line = JSON.stringify(packet) + '\n';
    const bytes = Buffer.byteLength(line);
    if (outboundBytes + bytes > MAX_OUTBOUND) throw Error('CLI unavailable');
    if (!blocked && !outbound.length) {
      blocked = !child.stdin.write(line);
    } else {
      outbound.push(line);
      outboundBytes += bytes;
      blocked = true;
    }
  };
  const runtime = new Runtime(journal, adapter, (packet, steerTurn) => {
    send(packet);
    if (steerTurn) agentTool?.wake?.(steerTurn);
  }, context, {
    comparisonVerifier: Boolean(config.role === 'verifier' && config.buildBinding),
  });
  const agentTool = config.agentTools ? require('./tools').create(config, journal, controls.signal, context,
    turn => runtime.checkSignal(turn), adapter.reportsText,
    turn => turn === (runtime.turn || runtime.inflight)) : null;
  const observe = event => {
    const result = runtime.observe(event);
    if (result?.accepted === 'steer') agentTool?.steered?.(result.turn, result.report);
    if (event.type === 'settled' && runtime.turns.get(event.turn)?.type === 'settled') agentTool?.settled?.(event.turn);
    return result;
  };
  const signal = sig => {
    if (!child?.pid) return;
    signalGroup(child.pid, sig);
  };
  function stop() {
    if (stopping) return;
    stopping = true;
    outbound.length = 0;
    outboundBytes = 0;
    controls.abort();
    if (!child) return finish(true, null, null);
    child.stdin?.destroy();
    if (child.stdout?.isPaused()) child.stdout.destroy();
    signal('SIGTERM');
    timer = setTimeout(() => signal('SIGKILL'), 3000);
  }
  const fail = error => {
    if (stopping) return;
    const reason = runtime.work === 'starting' && error?.code === 'NATIVE_MODEL_UNVERIFIED'
      ? 'model_unverified' : FAULT_REASONS.includes(error?.message) ? error.message : 'unavailable';
    try { journal.append('fault', { reason }); } catch { /* a failed journal already fences writes */ }
    stop();
  };
  const serveConnection = socket => {
    socket.setTimeout(5000, () => socket.destroy());
    let used = false;
    lines(socket, request => {
      if (used) return;
      used = true;
      try {
        if (digest(request.launch) !== digest(handle.launch)) throw Error('stale launch');
        if (request.key === toolKey && config.toolFile && !stopping && agentTool) {
          const { op, name, args, id } = request.command;
          if (op !== 'agent' || !permitted.has(name)
              || calls >= 4 || (!['active', 'starting_turn'].includes(runtime.work)
                && !(runtime.work === 'blocked' && !runtime.permissions.size))) {
            const reason = calls >= 4 ? 'The tool is busy. Try again later.' : !permitted.has(name) || op !== 'agent' ? 'The tool is unavailable.' : 'The tool turn is inactive.';
            socket.end(JSON.stringify({ value: require('./tools').refusal(reason) }) + '\n');
            return;
          }
          const turn = runtime.turn || runtime.inflight;
          calls++;
          socket.setTimeout(require('./tools').toolTimeout(name));
          agentTool(turn, id, name, args).then(value => socket.end(JSON.stringify({ value }) + '\n'),
            () => socket.end('{"error":"tool unavailable"}\n')).finally(() => { calls--; });
          return;
        }
        if (request.key !== handle.key) throw Error('stale launch');
        const cmd = request.command;
        let value;
        if (cmd.op === 'stop') { stop(); value = { stopping: true }; }
        else if (cmd.op === 'succession') {
          if (typeof cmd.attempt !== 'string' || !cmd.attempt) throw Error('invalid attempt');
          if (cmd.fence) {
            if (stopping || blocked || awaitingRole || calls || !require('./lifecycle').idle(runtime.inspect())) throw Error('session busy');
            fences.add(cmd.attempt);
          } else fences.delete(cmd.attempt);
          value = { fenced: fences.has(cmd.attempt) };
        } else if (cmd.op === 'takeover') {
          if (fences.size || awaitingRole || calls) throw Error('takeover unavailable');
          if (config.buildBinding || process.platform !== 'linux' || !adapter.manualArgv || stopping || blocked || manual
              || runtime.turn || runtime.inflight || context?.pending || !['idle', 'settled'].includes(runtime.work)
              || !/^\/dev\/pts\/[0-9]+$/.test(cmd.tty)) throw Error('takeover unavailable');
          const fd = fs.openSync(cmd.tty, fs.constants.O_RDWR | fs.constants.O_NOCTTY | fs.constants.O_NOFOLLOW);
          try {
            if (!require('node:tty').isatty(fd) || fs.fstatSync(fd).uid !== process.getuid()) throw Error('invalid terminal');
            journal.append('pausing');
            terminal = fd;
          } catch (error) { fs.closeSync(fd); throw error; }
          runtime.work = 'pausing';
          child.stdin.end();
          timer = setTimeout(() => signal('SIGTERM'), 3000);
          value = { paused: true };
        } else if (cmd.op === 'return') {
          if (stopping || child || runtime.work !== 'manual_ended' || cmd.seq !== journal.seq) throw Error('return unavailable');
          const resumed = connectors.machine(config.cli).native({ ...config, returning: true, conversation: runtime.conversation });
          journal.append('returning');
          runtime.work = 'starting';
          runtime.adapter = adapter = resumed;
          start();
          value = { returning: true };
        } else {
          if (['pausing', 'manual', 'manual_ended'].includes(runtime.work)
              && !['inspect', 'receipt', 'turn', 'replay', 'ack', 'review'].includes(cmd.op)) throw Error('manual control');
          if (stopping || blocked && !['inspect', 'receipt', 'turn', 'replay', 'ack'].includes(cmd.op)) throw Error('CLI unavailable');
          const input = cmd.op === 'submit' || cmd.op === 'steer';
          if ((input || cmd.op === 'report-notice') && fences.size) throw Error('succession fence');
          if (input && awaitingRole && (cmd.op !== 'submit' || !cmd.initialize)) throw Error('initialization required');
          value = runtime.command(cmd);
          if (cmd.op === 'report-notice' && agentTool?.noted(cmd.turn, cmd.key)) agentTool.wake?.(cmd.turn);
          if (cmd.op === 'replay' || cmd.op === 'inspect') {
            value.job = agentTool?.activity?.(runtime.turn) || null;
            value.providerAt = providerAt;
          }
          if (cmd.op === 'inspect' && cmd.detail === true) {
            const waits = [];
            if (journal.failed) waits.push('journal unavailable');
            if (journal.pending.length >= 3072) waits.push('machine acknowledgement');
            if (blocked) waits.push('CLI input drain');
            if (awaitingRole) waits.push('initial role');
            if (fences.size) waits.push('lead replacement');
            if (context?.pending) waits.push('context acknowledgement');
            if (runtime.inflight) waits.push('provider receipt');
            if (runtime.permissions.size) waits.push('approval');
            if (calls) waits.push('tool response');
            if (['manual', 'manual_ended', 'pausing'].includes(runtime.work)) waits.push('manual control');
            value.activity = { lastEvent: journal.lastEvent || null, unacknowledgedEvents: journal.pending.length,
              inputPending: !!runtime.inflight, waits, takeoverSupported: process.platform === 'linux'
                && !config.buildBinding && !!adapter.manualArgv };
          }
          if (cmd.op === 'inspect' && config.buildBinding) value.buildBinding = config.buildBinding;
          if (cmd.op === 'inspect') value.capabilities = [...value.capabilities, 'report_notice',
            ...(value.capabilities.includes('steer') && !value.capabilities.includes('report_steer') ? ['report_steer'] : [])];
          if (input && awaitingRole) awaitingRole = false;
          if (cmd.op === 'ack' && journal.pending.length <= 2048) setImmediate(resumeOutput);
        }
        socket.end(JSON.stringify({ value }) + '\n');
      } catch (error) {
        socket.end(JSON.stringify({ error: journal.failed ? 'journal unavailable' : error.message }) + '\n');
        if (journal.failed) stop();
      }
    }, () => socket.destroy());
  };
  let server = net.createServer(serveConnection), bound = false;
  server.maxConnections = 32;
  server.on('error', fail);
  // A /tmp cleanup can delete the socket directory while the agent keeps
  // running, leaving the machine unable to reach it. Recreate it in place.
  const healer = setInterval(() => {
    if (stopping || !bound) return;
    try { healSocket(); } catch { /* retried on the next tick */ }
  }, Number.isSafeInteger(config.socketHealMs) && config.socketHealMs > 0 ? config.socketHealMs : 15000);
  healer.unref();
  function healSocket() {
    try { if (fs.lstatSync(handle.socket).isSocket()) return; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const dir = path.dirname(handle.socket);
    try { fs.mkdirSync(dir, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const info = fs.lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) return;
    if (config.toolFile) {
      fs.writeFileSync(config.toolFile + '.tmp', toolDescriptor, { mode: 0o600 });
      fs.renameSync(config.toolFile + '.tmp', config.toolFile);
    }
    // Closing a Unix socket server unlinks its path, so close the orphaned
    // server before binding the replacement.
    server.close();
    fs.rmSync(handle.socket, { force: true });
    server = net.createServer(serveConnection);
    server.maxConnections = 32;
    server.on('error', () => server.close());
    server.listen(handle.socket);
  }
  function finish(gone, code, signalName) {
    stopping = true;
    outbound.length = 0;
    outboundBytes = 0;
    controls.abort();
    clearInterval(healer);
    clearTimeout(startup);
    if (terminal != null) fs.closeSync(terminal);
    server.close();
    try {
      journal.append(gone ? 'stopped' : 'exit_unconfirmed', { code, signal: signalName });
    } finally {
      journal.close();
      if (config.toolFile) fs.rmSync(config.toolFile, { force: true });
      try { fs.rmdirSync(path.dirname(handle.socket)); } catch {}
    }
  }

  async function closed(code, signalName) {
    clearTimeout(startup);
    const gone = await groupGone(child.pid, stopping ? 4000 : 0);
    if (gone) clearTimeout(timer);
    if (stopping || !gone) return finish(gone, code, signalName);
    child = null;
    if (manual) {
      manual = false;
      runtime.work = 'manual_ended';
      journal.append('manual_ended', { code, signal: signalName });
      return;
    }
    if (terminal == null) return finish(true, code, signalName);
    // The old process group is gone. Run the native client with this launch's
    // account and sandbox. The calling terminal supplies only its open tty.
    manual = true;
    runtime.work = 'manual';
    const env = { ...config.env, TERM: 'xterm-256color' };
    delete env.WHEELCHAIR_SESSION_TOKEN;
    const [file, ...args] = adapter.manualArgv();
    child = spawn(file, args, {
      cwd: config.cwd, env, detached: true, stdio: [terminal, terminal, terminal],
    });
    fs.closeSync(terminal);
    terminal = null;
    child.on('error', fail);
    child.once('close', closed);
    child.once('spawn', () => journal.append('manual', { pid: child.pid }));
  }

  function start() {
    blocked = false;
    outbound.length = 0;
    outboundBytes = 0;
    const env = { ...config.env };
    // Scoped tool calls authenticate in this process. Never pass the parent
    // session token to a CLI that only needs the tool descriptor.
    if (config.coordinatorShell || config.toolFile || config.buildBinding || config.agentTools === 'worker-write' || config.documentBinding || config.planningAttempt) delete env.WHEELCHAIR_SESSION_TOKEN;
    let serverFd;
    try {
      if (adapter.serverFile !== undefined) {
        const filename = path.join(handle.directory, `servers-${crypto.randomBytes(16).toString('hex')}`);
        serverFd = fs.openSync(filename, 'wx+', 0o600);
        fs.unlinkSync(filename);
        const bytes = Buffer.from(adapter.serverFile);
        for (let offset = 0; offset < bytes.length;) offset += fs.writeSync(serverFd, bytes, offset, bytes.length - offset, offset);
      }
      child = spawn(adapter.argv[0], adapter.argv.slice(1), {
        cwd: config.cwd, env, detached: true, stdio: serverFd === undefined ? ['pipe', 'pipe', 'ignore'] : ['pipe', 'pipe', 'ignore', serverFd],
      });
    } finally { if (serverFd !== undefined) fs.closeSync(serverFd); }
    startup = setTimeout(() => { if (runtime.work === 'starting') fail(); }, runtime.conversation ? 100000 : (config.startupMs || 10000));
    startup.unref();
    child.stdin.on('drain', flushOutbound);
    child.stdin.on('error', fail);
    child.on('error', fail);
    child.once('close', closed);
    resumeOutput = lines(child.stdout, frame => {
      if (adapter.isProviderEvent(frame)) providerAt = Date.now();
      const result = adapter.receive(frame, send, observe, agentTool);
      if (result?.then) result.catch(fail);
    }, fail, () => journal.pending.length >= 3072, config.coordinatorShell || permitted.has('wheelchair_read_attachment') ? MAX_MEDIA : MAX);
    child.once('spawn', () => {
      try {
        journal.append('launched', { pid: child.pid, runner: process.pid, cli: config.cli });
        if (!bound) { bound = true; server.listen(handle.socket); }
        adapter.start(send, observe);
      } catch { fail(); }
    });
  }
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, stop);
  start();
}

if (require.main === module) process.once('message', serve);
module.exports = { launch, reconnect, call, lines, groupGone, FAULT_REASONS };
