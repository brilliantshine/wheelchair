"use strict";
// Real Windows check. Every scenario runs in a separate, disposable service.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const godot = require("../lib/win-godot");
const names = [
  "clean-quit",
  "open-reuse",
  "dirty-quit",
  "game-running",
  "two-copies",
  "worker-merge",
  "guard",
];
function parseScenarios(value = "all") {
  const list = value.split(",");
  if (list.includes("all")) {
    if (list.length !== 1) throw new Error("all must stand alone");
    return [...names];
  }
  if (list.some((n) => !names.includes(n)))
    throw new Error(
      `Unknown scenario: ${list.filter((n) => !names.includes(n)).join(", ")}`,
    );
  return list;
}
function blockedProcesses(rows) {
  return rows.filter((p) => /godot|unity/i.test(p.Name || ""));
}
function parseProcessScan(raw) {
  if (!raw.trim()) throw new Error("process scan returned no output");
  const rows = JSON.parse(raw.replace(/^\uFEFF/, ""));
  if (!Array.isArray(rows))
    throw new Error("process scan did not return a list");
  return rows;
}
function readDriverAnswer(file) {
  if (!fs.existsSync(file)) return false;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}
module.exports = {
  parseScenarios,
  blockedProcesses,
  parseProcessScan,
  readDriverAnswer,
};
if (require.main === module)
  run().catch((e) => {
    console.error(e.stack || e);
    process.exitCode = 1;
  });

async function run() {
  let selected;
  try {
    selected = parseScenarios(process.env.WHEELCHAIR_GODOT_ONLY || "all");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
    return;
  }
  if (!process.env.WHEELCHAIR_GODOT) {
    console.log("SKIP: WHEELCHAIR_GODOT is unset");
    process.exitCode = 77;
    return;
  }
  if (selected.length > 1) {
    let code = 0,
      active,
      interrupted = false;
    const signalChild = (signal) => {
      interrupted = true;
      if (active) active.kill(signal);
    };
    const handlers = Object.fromEntries(
      ["SIGINT", "SIGTERM", "SIGHUP"].map((signal) => [
        signal,
        () => signalChild(signal),
      ]),
    );
    for (const [signal, handler] of Object.entries(handlers))
      process.on(signal, handler);
    try {
      for (const name of selected) {
        if (interrupted) {
          code = 1;
          break;
        }
        const status = await new Promise((resolve, reject) => {
          active = spawn(process.execPath, [__filename], {
            env: { ...process.env, WHEELCHAIR_GODOT_ONLY: name },
            stdio: "inherit",
          });
          active.once("error", reject);
          active.once("close", (result, signal) =>
            resolve(signal ? 1 : result),
          );
        });
        active = null;
        if (interrupted || (status !== 0 && status !== 77)) {
          code = status || 1;
          break;
        }
        if (status === 77) code = 77;
      }
    } finally {
      for (const [signal, handler] of Object.entries(handlers))
        process.off(signal, handler);
    }
    process.exitCode = code;
    return;
  }
  const name = selected[0];
  const started = Date.now(),
    id = crypto.randomBytes(6).toString("hex");
  const unit = `wc-godot-live-${id}`,
    thread = `godotlive${id}`,
    token = `live-${id}`,
    secret = `secret-${id}`;
  const root = path.resolve(__dirname, "../.."),
    wc = path.join(root, "viewer/app/wc.js");
  let dir,
    winDir,
    winDirWindows,
    repo,
    copy,
    copyWindows,
    env,
    child,
    session,
    serviceErrors = "",
    archived = false,
    interrupted = false;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const step = (text) =>
    console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${text}`);
  function command(program, args, options = {}) {
    const r = spawnSync(program, args, {
      encoding: "utf8",
      timeout: 30000,
      ...options,
    });
    if (r.status !== 0)
      throw new Error(`${program}: ${r.stderr || r.stdout || r.error}`);
    return r.stdout.trim();
  }
  function ps(script) {
    return command("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script,
    ]);
  }
  const quote = (s) => `'${s.replace(/'/g, "''")}'`;
  function processes() {
    const raw = ps(
      "$ErrorActionPreference='Stop'; $p=@(Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'godot|unity' } | Select-Object Name,ProcessId,ExecutablePath,CommandLine); ConvertTo-Json -InputObject $p -Compress",
    );
    return parseProcessScan(raw);
  }
  function ownProcesses() {
    return processes().filter(
      (p) =>
        p.ExecutablePath &&
        p.ExecutablePath.toLowerCase().startsWith(
          winDirWindows.toLowerCase() + "\\",
        ),
    );
  }
  async function poll(fn, timeout, description) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if (interrupted && !cleaning) throw new Error("interrupted");
      const v = await fn();
      if (v) return v;
      await delay(1000);
    }
    throw new Error(`timed out waiting for ${description}`);
  }
  async function api(route, body, method = "POST") {
    const r = await fetch(`${env.WHEELCHAIR_MACHINE_ORIGIN}${route}`, {
      method,
      headers: {
        "content-type": "application/json",
        "x-wheelchair-machine-secret": secret,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(`${route}: ${r.status} ${JSON.stringify(data)}`);
    return data;
  }
  async function client(kind, args, sessionToken = token) {
    return new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [wc, kind, ...args], {
        env: { ...env, WHEELCHAIR_SESSION_TOKEN: sessionToken },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "",
        err = "";
      const timer = setTimeout(() => p.kill("SIGKILL"), 60000);
      p.stdout.on("data", (b) => (out += b));
      p.stderr.on("data", (b) => (err += b));
      p.on("error", reject);
      p.on("close", (status) => {
        clearTimeout(timer);
        if (status !== 0)
          return reject(
            new Error(`${kind} ${args.join(" ")}: ${status} ${err || out}`),
          );
        try {
          resolve(JSON.parse(out));
        } catch {
          reject(new Error(`invalid client output: ${out} ${err}`));
        }
      });
    });
  }
  const win = (...args) => client("win", args);
  function check(ok, description, detail) {
    if (!ok) throw new Error(`${description}: ${JSON.stringify(detail)}`);
    step(description);
  }
  async function drive(op, projectCopy = copy) {
    const commandId = crypto.randomBytes(12).toString("hex"),
      folder = path.join(projectCopy, ".godot"),
      temp = path.join(folder, `command-${commandId}.tmp`),
      target = path.join(folder, "wheelchair-live-command.json"),
      output = path.join(folder, `wheelchair-live-out-${commandId}.json`);
    fs.writeFileSync(temp, JSON.stringify({ id: commandId, op }));
    fs.renameSync(temp, target);
    return poll(() => readDriverAnswer(output), 60000, `driver ${op}`);
  }
  function requests(pid) {
    const apps = JSON.parse(
      fs.readFileSync(path.join(state, "win", "apps.json"), "utf8"),
    );
    const editor = apps.find((app) => app.kind === "editor" && app.pid === pid);
    return editor.events.filter((event) => event.type === "quit-request")
      .length;
  }
  async function archive() {
    const result = await poll(
      async () => {
        const r = await api("/v1/archive", { thread_id: thread });
        return !r.pending && r;
      },
      60000,
      "archive",
    );
    archived = !result.kept?.length;
    return result;
  }
  async function cleanup() {
    cleaning = true;
    let scanFailed = false;
    if (session && env && !archived) {
      try {
        await win("editor", "--close");
        await poll(
          async () => (await win("editor", "--status")).state === "absent",
          30000,
          "editor close",
        );
      } catch (e) {
        console.error(`cleanup close: ${e.message}`);
      }
    }
    if (winDirWindows) {
      try {
        let owned = ownProcesses();
        if (owned.length) {
          ps(
            `$p=@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith(${quote(winDirWindows + "\\")}, [StringComparison]::OrdinalIgnoreCase) }); $p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop }`,
          );
          await poll(
            () => ownProcesses().length === 0,
            30000,
            "owned processes exit",
          );
        }
      } catch (e) {
        scanFailed = true;
        console.error(`cleanup processes: ${e.message}`);
      }
    }
    if (guardStarted) {
      try {
        step(
          "waiting up to four minutes for Godot AI ports 8642 and 9500 to be free",
        );
        await poll(() => ports().length === 0, 240000, "Godot AI ports free");
        guardStarted = false;
      } catch (e) {
        console.error(`cleanup ports: ${e.message}`);
      }
    }
    let safe = !winDirWindows && !guardStarted && !scanFailed;
    if (winDirWindows) {
      try {
        const remaining = ownProcesses();
        safe = remaining.length === 0 && !guardStarted && !scanFailed;
        console.log(
          `remaining Godot processes for this run: ${remaining.length ? JSON.stringify(remaining) : "none"}`,
        );
      } catch (e) {
        console.error(`cleanup scan: ${e.message}`);
      }
    }
    if (safe && session && env && !archived) {
      try {
        await archive();
      } catch (e) {
        console.error(`cleanup archive: ${e.message}`);
      }
    }
    spawnSync("systemctl", ["--user", "stop", `${unit}.service`], {
      timeout: 15000,
    });
    if (child) child.kill();
    if (safe) {
      for (const folder of [...copies, winDir, dir]) {
        if (!folder) continue;
        try {
          if (copies.has(folder) && !ownCopyPath(folder)) {
            console.error(`cleanup refused copy path: ${folder}`);
            continue;
          }
          fs.rmSync(folder, { recursive: true, force: true });
        } catch (e) {
          console.error(`cleanup remove ${folder}: ${e.message}`);
        }
      }
      const parents = new Set([...copies].filter(ownCopyPath).map(path.dirname));
      for (const parent of parents) {
        try {
          fs.rmdirSync(parent);
        } catch (e) {
          if (e.code !== "ENOENT")
            console.error(`cleanup remove ${parent}: ${e.message}`);
        }
      }
    }
    const parents = [...copies].filter(ownCopyPath).map(path.dirname);
    const retained = [winDir, dir, ...copies, ...parents].filter(
      (folder) => folder && fs.existsSync(folder),
    );
    if (retained.length || guardStarted) {
      if (retained.length)
        console.error(`cleanup retained: ${retained.join(", ")}`);
      if (guardStarted)
        console.error(
          "cleanup retained: Godot AI ports still occupied or scan failed",
        );
      return false;
    }
    console.log("remaining run folders: none");
    return safe;
  }
  const copies = new Set();
  function ownCopyPath(folder) {
    return path.basename(path.dirname(folder)) === thread &&
      path.basename(path.dirname(path.dirname(folder))) === "copies" &&
      path.basename(path.dirname(path.dirname(path.dirname(folder)))) === "Wheelchair";
  }
  let guardStarted = false;
  let source,
    godotWindows,
    state,
    sessions,
    cleaning = false;
  async function setup() {
    const liveRoot = path.join(
      process.env.HOME,
      ".local/state/wheelchair-windows-live",
    );
    fs.mkdirSync(liveRoot, { recursive: true });
    dir = path.join(liveRoot, id);
    fs.mkdirSync(dir);
    const tempWindows = ps("[IO.Path]::GetTempPath()");
    winDirWindows = path.win32.join(tempWindows, `wheelchair-godot-live-${id}`);
    winDir = command("wslpath", ["-u", winDirWindows]);
    fs.mkdirSync(winDir);
    source = path.resolve(process.env.WHEELCHAIR_GODOT);
    for (const entry of fs.readdirSync(path.dirname(source), {
      withFileTypes: true,
    }))
      if (entry.isFile() && /\.exe$/i.test(entry.name))
        fs.copyFileSync(
          path.join(path.dirname(source), entry.name),
          path.join(winDir, entry.name),
        );
    fs.writeFileSync(path.join(winDir, "._sc_"), "");
    fs.writeFileSync(path.join(winDir, "_sc_"), "");
    godotWindows = path.win32.join(winDirWindows, path.basename(source));
    const bin = path.join(dir, "bin");
    sessions = path.join(dir, "sessions");
    repo = path.join(dir, "repo");
    state = path.join(dir, "state");
    fs.mkdirSync(bin);
    fs.mkdirSync(state);
    fs.mkdirSync(repo);
    fs.writeFileSync(sessions, "");
    fs.writeFileSync(
      path.join(bin, "tmux"),
      `#!/bin/sh\ncase "$1" in\n list-sessions) cat '${sessions}' ;;\n kill-session) sed -i "/^\${3#=}$/d" '${sessions}' ;;\n capture-pane) printf 'auto mode on\\n❯ Try anything\\n' ;;\nesac\nexit 0\n`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(bin, "claude"),
      '#!/bin/sh\ncase "$1" in --version) echo claude-test ;; auth) echo \'{"loggedIn":true}\' ;; esac\n',
      { mode: 0o755 },
    );
    const secretFile = path.join(dir, "secret");
    fs.writeFileSync(secretFile, secret, { mode: 0o600 });
    fs.cpSync(path.join(__dirname, "fixtures/godot-min"), repo, {
      recursive: true,
    });
    if (name === "guard") {
      const input = path.resolve(process.env.WHEELCHAIR_GODOT_ADDON);
      const addon = fs.existsSync(
        path.join(input, "addons", "godot_ai", "plugin.cfg"),
      )
        ? path.join(input, "addons", "godot_ai")
        : input;
      if (!fs.existsSync(path.join(addon, "plugin.cfg")))
        throw new Error(`Godot add-on missing plugin.cfg: ${addon}`);
      fs.cpSync(addon, path.join(repo, "addons", "godot_ai"), {
        recursive: true,
      });
      const project = path.join(repo, "project.godot");
      fs.writeFileSync(
        project,
        fs
          .readFileSync(project, "utf8")
          .replace(
            '"res://addons/wheelchair_live/plugin.cfg"',
            '"res://addons/wheelchair_live/plugin.cfg", "res://addons/godot_ai/plugin.cfg"',
          ),
      );
    }
    const uvxWindows = ps(
      "(Get-Command uvx.exe -ErrorAction SilentlyContinue).Source",
    );
    const uvx = uvxWindows
      ? command("wslpath", ["-u", uvxWindows])
      : "/mnt/c/Windows/System32/cmd.exe";
    fs.writeFileSync(
      path.join(repo, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          godot: {
            command: uvx,
            args: [
              "--from",
              "godot-ai==4.6.3",
              "godot-ai",
              "attach",
              "--disable-telemetry",
            ],
          },
        },
      }),
    );
    command("git", ["init", "-q", repo]);
    command("git", ["-C", repo, "config", "user.name", "Live Test"]);
    command("git", [
      "-C",
      repo,
      "config",
      "user.email",
      "live@example.invalid",
    ]);
    command("git", ["-C", repo, "add", "."]);
    command("git", ["-C", repo, "commit", "-qm", "Godot fixture"]);
    step("fixture committed before session");
    const port = await new Promise((resolve) => {
      const server = http.createServer();
      server.listen(0, "127.0.0.1", () => {
        const n = server.address().port;
        server.close(() => resolve(n));
      });
    });
    env = {
      ...process.env,
      WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${port}`,
      WHEELCHAIR_SESSION_TOKEN: token,
    };
    delete env.WHEELCHAIR_MACHINE_URL;
    child = spawn(
      "systemd-run",
      [
        "--user",
        "--wait",
        "--pipe",
        `--unit=${unit}`,
        `--setenv=PATH=${bin}:${process.env.PATH}`,
        process.execPath,
        path.join(root, "machine/service.js"),
        "--stateDir",
        state,
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--secretFile",
        secretFile,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (b) => process.stdout.write(b));
    child.stderr.on("data", (b) => {
      serviceErrors += b.toString();
      process.stderr.write(b);
    });
    await poll(
      async () => {
        try {
          return (
            (await fetch(`${env.WHEELCHAIR_MACHINE_ORIGIN}/health`)).status <
            500
          );
        } catch {
          return false;
        }
      },
      30000,
      "service startup",
    );
    session = await api("/v1/sessions", {
      role: ["two-copies", "worker-merge", "guard", "game-running"].includes(name)
        ? "sub-lead"
        : "lead",
      cli: "claude",
      thread_id: thread,
      token,
      worktree: repo,
    });
    fs.writeFileSync(sessions, `${session.name}\n`);
    check(
      session.editor_tools?.includes("godot"),
      "session has Godot tool",
      session,
    );
    const location = await api("/v1/project-tools/godot-location", {
      path: repo,
      action: "save",
      location: godotWindows,
    });
    check(
      location.found?.path?.toLowerCase() === godotWindows.toLowerCase(),
      "saved copied Godot location",
      location,
    );
  }
  async function open(activeWin = win) {
    const info = await activeWin("info");
    check(info.ok && info.ready, "bridge ready", info);
    copy = info.copy_linux;
    copies.add(copy);
    copyWindows = info.copy_windows;
    const first = await activeWin("editor");
    check(
      first.owned && ["starting", "open"].includes(first.state),
      "editor launched and owned",
      first,
    );
    const opened = await poll(
      async () => {
        const r = await activeWin("editor", "--status");
        return r.state === "open" && r;
      },
      600000,
      "editor open",
    );
    check(
      opened.owned &&
        opened.pid === first.pid &&
        opened.project_windows.toLowerCase() === copyWindows.toLowerCase() &&
        opened.program.toLowerCase() === godotWindows.toLowerCase() &&
        opened.unsaved === false,
      "editor identity and clean state",
      opened,
    );
    const answer = await drive("ping");
    check(answer.op === "ping", "fixture driver answered ping", answer);
    return first;
  }
  async function discover() {
    return godot.discover(
      {
        ps: async (script) => {
          const r = spawnSync(
            "powershell.exe",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            { encoding: "utf8", timeout: 30000 },
          );
          return {
            code: r.status === 0 ? 0 : 1,
            stdout: r.stdout || "",
            stderr: r.stderr || String(r.error || ""),
          };
        },
      },
      copyWindows,
      [path.basename(source)],
      state,
    );
  }
  async function openReuse(first) {
    const again = await win("editor");
    check(
      again.pid === first.pid && again.owned,
      "same session reuses editor",
      again,
    );
    const owned = ownProcesses();
    const scan = await godot.discover(
      {
        ps: async (script) => {
          const r = spawnSync(
            "powershell.exe",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            { encoding: "utf8", timeout: 30000 },
          );
          return {
            code: r.status === 0 ? 0 : 1,
            stdout: r.stdout || "",
            stderr: r.stderr || String(r.error || ""),
          };
        },
      },
      copyWindows,
      [path.basename(source)],
      state,
    );
    check(
      owned.length === 1 &&
        owned[0].ProcessId === first.pid &&
        !scan.ambiguous &&
        scan.editors.length === 1 &&
        scan.editor?.pid === first.pid,
      "one owned editor process",
      { owned, scan },
    );
    const secondToken = crypto.randomUUID();
    const other = await api("/v1/sessions", {
      role: "worker",
      cli: "claude",
      thread_id: thread,
      token: secondToken,
      worktree: repo,
    });
    fs.appendFileSync(sessions, `${other.name}\n`);
    const shared = await client("win", ["editor"], secondToken);
    check(
      shared.pid === first.pid && shared.owned,
      "second session reuses editor",
      shared,
    );
    await win("stop");
    const status = await client("win", ["editor", "--status"], secondToken);
    check(
      status.state === "open" && status.pid === first.pid,
      "win stop leaves editor open",
      status,
    );
  }
  async function close(closer = win) {
    await closer("editor", "--close");
    await poll(
      async () => (await closer("editor", "--status")).state === "absent",
      60000,
      "editor absent",
    );
    step("editor closed");
    const sync = await closer("sync");
    check(
      !sync.conflicts.length && !sync.unresolved.length,
      "sync has no conflicts",
      sync,
    );
    await archive();
    check(!fs.existsSync(copy), "archive removed copy", copy);
  }
  async function cleanQuit() {
    await open();
    await close();
  }
  async function reuseScenario() {
    const first = await open();
    await openReuse(first);
    await close();
  }
  async function dirtyQuit() {
    const first = await open();
    const scene = path.join(copy, "main.tscn");
    const original = fs.readFileSync(scene);
    await drive("dirty");
    const dirty = await poll(
      async () => {
        const status = await win("editor", "--status");
        return status.unsaved && status;
      },
      60000,
      "unsaved status",
    );
    check(dirty.pid === first.pid, "status shows unsaved scene", dirty);
    for (let attempt = 1; attempt <= 2; attempt++) {
      const result = await win("editor", "--close");
      check(
        result.pid === first.pid && /Quit requested/.test(result.reason),
        `quit ${attempt} requested`,
        result,
      );
      const until = Date.now() + (attempt === 1 ? 5000 : 1000);
      do {
        const status = await win("editor", "--status");
        check(
          status.state === "open" &&
            status.pid === first.pid &&
            fs.readFileSync(scene).equals(original),
          `quit ${attempt} keeps editor and scene`,
          status,
        );
        if (Date.now() < until) await delay(500);
      } while (Date.now() < until);
    }
    check(
      requests(first.pid) === 2,
      "both quit requests recorded",
      requests(first.pid),
    );
    const saved = await drive("save");
    step(
      `driver saved; confirmation windows hidden: ${saved.hidden_confirmations}`,
    );
    await close();
    check(
      fs
        .readFileSync(path.join(repo, "main.tscn"), "utf8")
        .includes("LiveUnsaved"),
      "saved scene synced to checkout",
    );
  }
  async function twoCopies() {
    const origin = path.join(dir, "origin.git");
    command("git", ["clone", "--bare", repo, origin]);
    command("git", ["-C", repo, "remote", "add", "origin", origin]);
    const workerToken = crypto.randomUUID();
    const worker = await api("/v1/sessions", {
      role: "worker",
      cli: "claude",
      thread_id: thread,
      token: workerToken,
      project_dir: repo,
      base: "HEAD",
      started_by: session.name,
    });
    check(
      worker.created_worktree && worker.worktree !== repo && worker.branch,
      "separate worker checkout created",
      worker,
    );
    fs.appendFileSync(sessions, `${worker.name}\n`);
    const lead = await open();
    const workerWin = (...args) => client("win", args, workerToken);
    const info = await workerWin("info");
    check(
      info.ok && info.ready && info.copy_linux !== copy,
      "worker copy ready",
      info,
    );
    const started = await workerWin("editor");
    const opened = await poll(
      async () => {
        const status = await workerWin("editor", "--status");
        return status.state === "open" && status;
      },
      600000,
      "worker editor open",
    );
    const leadStatus = await win("editor", "--status");
    check(
      opened.owned &&
        opened.pid === started.pid &&
        opened.pid !== lead.pid &&
        opened.project_windows.toLowerCase() ===
          info.copy_windows.toLowerCase() &&
        leadStatus.pid === lead.pid &&
        leadStatus.project_windows.toLowerCase() === copyWindows.toLowerCase(),
      "editors report their distinct processes and project paths",
      { leadStatus, opened },
    );
    check(
      (await drive("ping", info.copy_linux)).op === "ping",
      "worker driver responds",
    );
    await workerWin("editor", "--close");
    await poll(
      async () => (await workerWin("editor", "--status")).state === "absent",
      60000,
      "worker editor absent",
    );
    const remaining = await win("editor", "--status");
    check(
      remaining.state === "open" &&
        remaining.pid === lead.pid &&
        (await drive("ping")).op === "ping",
      "lead editor remains open and responds",
      remaining,
    );
    await close();
    check(!fs.existsSync(info.copy_linux), "archive removed worker copy");
  }
  async function workerMerge() {
    const origin = path.join(dir, "origin.git");
    command("git", ["clone", "--bare", repo, origin]);
    command("git", ["-C", repo, "remote", "add", "origin", origin]);
    const workerToken = crypto.randomUUID();
    const worker = await api("/v1/sessions", {
      role: "worker",
      cli: "claude",
      thread_id: thread,
      token: workerToken,
      project_dir: repo,
      base: "HEAD",
      started_by: session.name,
    });
    fs.appendFileSync(sessions, `${worker.name}\n`);
    check(
      worker.created_worktree && worker.branch && worker.worktree !== repo,
      "separate worker checkout created",
      worker,
    );
    const workerWin = (...args) => client("win", args, workerToken);
    const workerGit = (...args) => client("git", args, workerToken);
    const parentGit = (...args) => client("git", args);
    fs.writeFileSync(
      path.join(worker.worktree, "worker.txt"),
      "live worker fixture\n",
    );
    check(
      (
        await workerGit(
          "commit",
          "--paths",
          "worker.txt",
          "--message",
          "Identify live worker",
        )
      ).ok,
      "worker has separate commit",
    );
    await open(workerWin);
    await drive("play");
    await poll(
      async () => {
        const scan = await godot.discover(
          {
            ps: async (script) => {
              const r = spawnSync(
                "powershell.exe",
                ["-NoProfile", "-NonInteractive", "-Command", script],
                { encoding: "utf8", timeout: 30000 },
              );
              return {
                code: r.status === 0 ? 0 : 1,
                stdout: r.stdout || "",
                stderr: r.stderr || String(r.error || ""),
              };
            },
          },
          copyWindows,
          [path.basename(source)],
          state,
        );
        return scan.games.length === 1;
      },
      60000,
      "worker game",
    );
    const blocked = await workerWin("editor", "--prepare-merge");
    check(
      blocked.state === "blocked" &&
        blocked.reason.includes("The game is still running from this copy.") &&
        blocked.reason.includes("Close it and retry."),
      "merge preparation blocked by game",
      blocked,
    );
    await drive("stop");
    await drive("dirty");
    await drive("save");
    const dirty = await poll(
      async () => {
        const result = await workerWin("editor", "--prepare-merge");
        if (result.state === "blocked") return false;
        return result;
      },
      60000,
      "dirty merge preparation",
    );
    check(
      dirty.state === "dirty" &&
        dirty.paths.includes("main.tscn") &&
        (await workerWin("editor", "--status")).state === "absent",
      "saved worker scene requires commit",
      dirty,
    );
    let refusal = "";
    try {
      await parentGit("merge", worker.branch);
    } catch (error) {
      refusal = error.message;
    }
    check(
      /send this back to the worker/i.test(refusal),
      "parent merge refused before preparation",
      refusal,
    );
    const status = spawnSync(
      "git",
      [
        "-C",
        worker.worktree,
        "status",
        "--porcelain",
        "-z",
        "--untracked-files=all",
      ],
      { encoding: "utf8" },
    );
    if (status.status !== 0)
      throw new Error(`git status failed: ${status.stderr}`);
    const paths = status.stdout
      .split("\0")
      .filter(Boolean)
      .map((entry) => {
        if (/[RC]/.test(entry.slice(0, 2)))
          throw new Error(`unexpected rename or copy: ${entry}`);
        const name = entry.slice(3);
        if (name.includes(","))
          throw new Error(`cannot commit path containing a comma: ${name}`);
        return name;
      });
    check(
      (
        await workerGit(
          "commit",
          "--paths",
          paths.join(","),
          "--message",
          "Save live worker scene",
        )
      ).ok,
      "worker committed saved scene",
      paths,
    );
    const ready = await workerWin("editor", "--prepare-merge");
    const head = command("git", ["-C", worker.worktree, "rev-parse", "HEAD"]);
    check(
      ready.state === "ready" &&
        ready.branch === worker.branch &&
        ready.head === head,
      "worker ready at committed head",
      ready,
    );
    check(
      (await parentGit("merge", "--no-edit", ready.branch)).ok,
      "worker merged",
    );
    check(
      fs
        .readFileSync(path.join(repo, "main.tscn"), "utf8")
        .includes("LiveUnsaved"),
      "lead checkout contains saved node",
    );
    await poll(
      async () =>
        !(await api(`/v1/sessions/${worker.name}`, undefined, "DELETE"))
          .pending,
      60000,
      "worker stop",
    );
    check(
      (await parentGit("worktree-remove", worker.name)).ok &&
        !fs.existsSync(worker.worktree) &&
        !fs.existsSync(copy),
      "worker checkout and copy removed",
    );
    await archive();
  }
  async function gameRunning() {
    const origin = path.join(dir, "origin.git");
    command("git", ["clone", "--bare", repo, origin]);
    command("git", ["-C", repo, "remote", "add", "origin", origin]);
    const workerToken = crypto.randomUUID();
    const worker = await api("/v1/sessions", {
      role: "worker", cli: "claude", thread_id: thread, token: workerToken,
      project_dir: repo, base: "HEAD", started_by: session.name,
    });
    fs.appendFileSync(sessions, `${worker.name}\n`);
    check(worker.created_worktree && worker.worktree !== repo,
      "separate worker checkout created", worker);
    const workerWin = (...args) => client("win", args, workerToken);
    const first = await open(workerWin);
    await drive("play");
    const playing = await poll(
      async () => {
        const scan = await discover();
        return scan.games.length === 1 && scan;
      },
      60000,
      "game process",
    );
    check(
      playing.editor?.pid === first.pid,
      "editor and one game running",
      playing,
    );
    const blocked = await workerWin("editor", "--close");
    const reason =
      "The game is still running from this copy. Close it and retry.";
    check(
      blocked.state === "blocked" && blocked.reason === reason,
      "close blocked by game",
      blocked,
    );
    check(requests(first.pid) === 0, "no quit request before archive");
    const kept = await archive();
    check(
      kept.kept?.some(
        (item) => item.worktree === worker.worktree && item.reason?.includes(reason),
      ) && fs.existsSync(copy) && fs.existsSync(worker.worktree),
      "archive keeps copy with game reason",
      kept,
    );
    const still = await discover();
    check(
      still.editor?.pid === first.pid &&
        still.games.length === 1 &&
        requests(first.pid) === 0,
      "editor and game remain without quit request",
      still,
    );
    await drive("stop");
    await poll(
      async () => !(await discover()).games.length,
      60000,
      "game stop",
    );
    const finished = await archive();
    check(
      !fs.existsSync(copy) && !fs.existsSync(worker.worktree) && requests(first.pid) === 1,
      "second archive closes editor and removes copy and checkout",
      finished,
    );
  }
  class McpClient {
    constructor(entry) {
      this.next = 0;
      this.pending = new Map();
      this.buffer = "";
      this.errors = "";
      this.child = spawn(entry.command, entry.args, {
        cwd: repo,
        env,
        stdio: "pipe",
      });
      this.closed = new Promise((resolve) => this.child.once("close", resolve));
      this.child.stderr.on("data", (data) => {
        this.errors = (this.errors + data).slice(-4000);
      });
      this.child.on("error", (error) => this.fail(error));
      this.child.on("close", (code) =>
        this.fail(new Error(`MCP exited ${code}: ${this.errors}`)),
      );
      this.child.stdout.on("data", (data) => {
        this.buffer += data;
        let end;
        while ((end = this.buffer.indexOf("\n")) >= 0) {
          const line = this.buffer.slice(0, end).trim();
          this.buffer = this.buffer.slice(end + 1);
          if (!line) continue;
          let message;
          try {
            message = JSON.parse(line);
          } catch {
            this.fail(new Error(`invalid MCP JSON: ${line}`));
            continue;
          }
          const pending = this.pending.get(message.id);
          if (!pending || message.method) continue;
          this.pending.delete(message.id);
          clearTimeout(pending.timer);
          if (message.error)
            pending.reject(new Error(JSON.stringify(message.error)));
          else pending.resolve(message.result);
        }
      });
    }
    fail(error) {
      for (const item of this.pending.values()) {
        clearTimeout(item.timer);
        item.reject(error);
      }
      this.pending.clear();
    }
    request(method, params, timeout = 60000) {
      const id = ++this.next;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`MCP ${method} timeout: ${this.errors}`));
        }, timeout);
        this.pending.set(id, { resolve, reject, timer });
        this.child.stdin.write(
          JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n",
        );
      });
    }
    async init() {
      await this.request("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "wheelchair-live", version: "1" },
      });
      this.child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }) + "\n",
      );
      return this.request("tools/list", {});
    }
    async call(name, args) {
      return this.request("tools/call", { name, arguments: args });
    }
    async close() {
      this.child.stdin.end();
      await Promise.race([
        this.closed,
        delay(15000).then(() => {
          throw new Error("MCP client did not exit");
        }),
      ]);
    }
  }
  function mcpText(result) {
    return (result.content || [])
      .filter((c) => c.type === "text")
      .map((c) => c.text)
      .join("\n");
  }
  function ports() {
    return parseProcessScan(
      ps(
        "$ErrorActionPreference='Stop'; $p=@(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 8642,9500 } | Select-Object LocalAddress,LocalPort,OwningProcess); ConvertTo-Json -InputObject $p -Compress",
      ),
    );
  }
  async function guard() {
    const origin = path.join(dir, "origin.git");
    command("git", ["clone", "--bare", repo, origin]);
    command("git", ["-C", repo, "remote", "add", "origin", origin]);
    const workerToken = crypto.randomUUID();
    const worker = await api("/v1/sessions", {
      role: "worker",
      cli: "claude",
      thread_id: thread,
      token: workerToken,
      project_dir: repo,
      base: "HEAD",
      started_by: session.name,
    });
    fs.appendFileSync(sessions, `${worker.name}\n`);
    check(
      worker.created_worktree && worker.worktree !== repo,
      "separate guard worker checkout",
      worker,
    );
    const workerProject = path.join(worker.worktree, "project.godot");
    fs.writeFileSync(
      workerProject,
      fs
        .readFileSync(workerProject, "utf8")
        .replace("Wheelchair live Godot", "Worker live Godot"),
    );
    const lead = await open();
    const leadCopy = copy,
      leadWindows = copyWindows;
    const workerWin = (...args) => client("win", args, workerToken);
    const workerEditor = await open(workerWin);
    const workerCopy = copy,
      workerWindows = copyWindows;
    check(
      lead.pid !== workerEditor.pid &&
        leadWindows.toLowerCase() !== workerWindows.toLowerCase(),
      "guard editors have distinct projects",
    );
    const configPath = path.join(state, "settings", `${session.name}.mcp.json`);
    const entry = JSON.parse(fs.readFileSync(configPath, "utf8")).mcpServers
      .godot;
    const expected = [
      "--from",
      "godot-ai==4.6.3",
      "godot-ai",
      "attach",
      "--disable-telemetry",
    ];
    check(
      entry.command === process.execPath &&
        entry.args[0] === path.join(root, "machine/lib/godot-guard.js") &&
        entry.args[1] === "--" &&
        /uvx\.exe$/i.test(entry.args[2]) &&
        JSON.stringify(entry.args.slice(3)) === JSON.stringify(expected),
      "session config launches pinned guard",
      entry,
    );
    async function listed(client) {
      return poll(
        async () => {
          const response = await client.call("session_manage", { op: "list" });
          const parsed = JSON.parse(mcpText(response));
          const sessions = parsed.sessions || [];
          const match = (target) =>
            sessions.find(
              (item) =>
                item.project_path
                  ?.replace(/\\/g, "/")
                  .replace(/\/$/, "")
                  .toLowerCase() ===
                target.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase(),
            );
          const leadSession = match(leadWindows),
            workerSession = match(workerWindows);
          return leadSession && workerSession && { leadSession, workerSession };
        },
        60000,
        "both MCP sessions",
      );
    }
    let mcpClient;
    try {
      mcpClient = new McpClient(entry);
      guardStarted = true;
      await mcpClient.init();
      const found = await listed(mcpClient);
      check(true, "both projects listed by path", found);
      const noId = await mcpClient.call("project_manage", {
        op: "settings_get",
        params: { key: "application/config/name" },
      });
      check(
        noId.isError && /session_id/.test(mcpText(noId)),
        "guard refuses missing session id",
        noId,
      );
      const quit = await mcpClient.call("editor_manage", {
        op: "quit",
        session_id: found.workerSession.session_id,
      });
      check(
        quit.isError && /close Godot/i.test(mcpText(quit)),
        "guard refuses editor quit",
        quit,
      );
      check(
        (await win("editor", "--status")).pid === lead.pid &&
          (await workerWin("editor", "--status")).pid === workerEditor.pid,
        "both editors remain open",
      );
      for (const [item, expectedName] of [
        [found.leadSession, "Wheelchair live Godot"],
        [found.workerSession, "Worker live Godot"],
      ]) {
        const read = await mcpClient.call("project_manage", {
          op: "settings_get",
          params: { key: "application/config/name" },
          session_id: item.session_id,
        });
        check(
          !read.isError && mcpText(read).includes(expectedName),
          `read reaches ${expectedName}`,
          read,
        );
      }
      await mcpClient.close();
      mcpClient = null;
      mcpClient = new McpClient(entry);
      await mcpClient.init();
      await listed(mcpClient);
      step("both sessions remain for second mcpClient");
      await workerWin("editor", "--close");
      await poll(
        async () => (await workerWin("editor", "--status")).state === "absent",
        60000,
        "worker close",
      );
      step(`ports after worker closes: ${JSON.stringify(ports())}`);
      await win("editor", "--close");
      await poll(
        async () => (await win("editor", "--status")).state === "absent",
        60000,
        "lead close",
      );
      const listening = ports();
      step(`ports before archive: ${JSON.stringify(listening)}`);
      const owner = listening.find((p) => p.LocalPort === 8642)?.OwningProcess;
      check(owner, "port 8642 listening before copy removal", listening);
      const result = await archive();
      const afterArchive = ports();
      step(`ports after archive: ${JSON.stringify(afterArchive)}`);
      for (const [label, folder] of [
        ["lead", leadCopy],
        ["worker", workerCopy],
      ]) {
        step(
          `${label} copy after archive: ${fs.existsSync(folder) ? "retained" : "removed"} (${folder})`,
        );
      }
      step(`archive result: ${JSON.stringify(result)}`);
      for (const [label, folder] of [["lead", leadCopy], ["worker", workerCopy]]) {
        if (fs.existsSync(folder)) {
          check(serviceErrors.split("\n").some((line) => line.includes(folder)),
            `${label} held copy is logged and left behind`, serviceErrors);
        }
      }
      check(afterArchive.some((p) => p.LocalPort === 8642 && p.OwningProcess === owner),
        "same port 8642 owner listening through copy removal", { listening, afterArchive });
      await mcpClient.close();
      mcpClient = null;
    } finally {
      if (mcpClient) await mcpClient.close();
    }
    step(
      "waiting up to four minutes for Godot AI ports 8642 and 9500 to be free",
    );
    await poll(() => ports().length === 0, 240000, "Godot AI ports free");
    guardStarted = false;
    step("Godot AI ports are free");
    for (const folder of [leadCopy, workerCopy]) {
      if (fs.existsSync(folder)) {
        check(ownCopyPath(folder), "retained copy belongs to this run", folder);
        fs.rmSync(folder, { recursive: true, force: true });
      }
    }
    check(
      !fs.existsSync(leadCopy) && !fs.existsSync(workerCopy),
      "both guard copies removed after server exit",
      { leadCopy, workerCopy },
    );
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, () => {
      interrupted = true;
    });
  let code = 1;
  try {
    const running = blockedProcesses(processes());
    if (running.length) {
      console.error(
        `Refusing: Godot or Unity processes are running: ${JSON.stringify(running)}`,
      );
      process.exitCode = 2;
      return;
    }
    {
      const listening = ports();
      if (listening.length) {
        console.error(
          `Refusing: Godot AI ports are listening: ${JSON.stringify(listening)}`,
        );
        process.exitCode = 2;
        return;
      }
    }
    step("preflight: no Godot or Unity processes");
    if (
      ![
        "clean-quit",
        "open-reuse",
        "dirty-quit",
        "game-running",
        "two-copies",
        "worker-merge",
        "guard",
      ].includes(name)
    ) {
      console.log(`not covered - ${name}: not built yet`);
      process.exitCode = 77;
      return;
    }
    if (name === "guard" && !process.env.WHEELCHAIR_GODOT_ADDON) {
      console.log("not covered - guard: WHEELCHAIR_GODOT_ADDON unset");
      process.exitCode = 77;
      return;
    }
    await setup();
    if (name === "open-reuse") await reuseScenario();
    else if (name === "dirty-quit") await dirtyQuit();
    else if (name === "game-running") await gameRunning();
    else if (name === "two-copies") await twoCopies();
    else if (name === "worker-merge") await workerMerge();
    else if (name === "guard") await guard();
    else await cleanQuit();
    code = 0;
    if (interrupted) throw new Error("interrupted");
  } catch (e) {
    console.error(`not ok - ${name}: ${e.stack || e}`);
  } finally {
    if (!(await cleanup())) code = 1;
  }
  if (code === 0) console.log(`ok - ${name}`);
  process.exitCode = code;
}
