<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/logo-light.svg">
    <img alt="wheelchair" src="docs/logo-light.svg" width="260" height="64">
  </picture>
</h1>

wheelchair runs coding agents on your machine and lets you steer them from a browser or phone.

Work runs in a thread with a lead agent. After it merges, you can keep going in the same thread with another round. Each piece of work ends in one pull request per changed repository:

- **Small fixes**: the lead makes the change, has another agent check it, and opens the
  pull request.
- **Features** go through a plan. The lead maps the code, asks you one question at a time,
  and writes a spec. Fresh reviewers (from both model families when Settings asks for both)
  check the plan, workers build it, and a separate verifier checks the result.

The plan lives in `docs/plans/<slug>/` in the repo, not in an agent's memory, so you can stop
and pick it up later. The lead's full rules are in `protocol/app/lead.md`.

See [the guide](docs/guide/README.md) for what wheelchair can do and how to approach things.

## Where's the code?

Nowhere in the app, on purpose. wheelchair assumes that a software developer working with coding agents does not gain information by looking at the code itself. You work above the code and contribute the design decisions, while the agents read, write, and check the source.

You can still go into depth on architecture or how something should be built at a low level, but that is optional. There are no plans to add a code viewer or editor to wheelchair.

## Using the app

### First time

#### Quick install

```bash
(t=$(mktemp); trap 'rm -f "$t"' EXIT; curl -fsSL https://raw.githubusercontent.com/brilliantshine/wheelchair/main/install/bootstrap.sh -o "$t" && bash "$t")
```

This requires `curl`, already installed on macOS and most Debian/Ubuntu machines. If it
is missing on Debian/Ubuntu, run `sudo apt install curl` first.

Quick install supports Debian/Ubuntu and macOS. On Apple Silicon it installs Homebrew if
needed; on Intel Macs, install the tools or Homebrew first. WSL2 is untested: enable
systemd in `/etc/wsl.conf` and quit Tailscale on Windows first.

It installs missing dependencies, clones wheelchair to `~/wheelchair`, runs GitHub and
Tailscale sign-ins if needed, and runs `./install.sh --serve`. To choose another folder,
set `WHEELCHAIR_DIR=<path>` or use `--dir <path>` by replacing the last part of the
command with `bash "$t" --dir <path>`. It is safe to re-run if you stop partway.

#### Manual setup

1. Install the [basic tools](#dependencies) on the machine that will run the agents
   (Linux with systemd or macOS with launchd; on Windows, see "On Windows"). Sign in to
   GitHub CLI and Tailscale.
2. Run `./install.sh --serve` (see "Install"). Serving is what starts the app and the
   service that runs agent sessions.

#### After install

1. Accept the offered `tailscale serve ...` commands (`sudo tailscale` on Linux) to
   publish the app on your tailnet, or run the ones it prints later; until they run,
   other devices can't reach the app.
2. Open the link printed by the installer on each device (`node viewer/server.js --url`
   prints it again). It carries a token that signs the browser in; after that,
   `https://<machine>.<tailnet>.ts.net/wheelchair/app/` works on its own.
   `node viewer/server.js --rotate-token` signs every device out.
3. Follow the home page checklist to install and sign in to an agent from Settings.
   Settings also holds your models, diagram preference, writing style and project folder.

### On macOS

Try [Quick install](#quick-install) above; the manual steps below are a fallback.

1. Install the Xcode command line tools for git and python3: open Terminal and run
   `xcode-select --install`. Install [Homebrew](https://brew.sh/), then run
   `brew install node tmux gh`. Install the [Tailscale Mac app](https://tailscale.com/download/mac)
   and sign in to it and `gh`.
2. Clone this repository, open its folder in Terminal, and run `./install.sh --serve`.
   A Mac does not serve by default without the flag. The installer finds the Tailscale CLI
   inside `/Applications/Tailscale.app` if it is not on PATH. Accept its offered Tailscale
   mappings, then follow [After install](#after-install) above.
3. The launchd services run only while you are logged in. To bring them back after a
   restart, log in, or turn on automatic login in System Settings → Users & Groups. To
   keep the Mac awake, run `sudo pmset -a sleep 0 disksleep 0`, or use System Settings →
   Energy, "Prevent automatic sleeping".

The service files are `~/Library/LaunchAgents/com.wheelchair.viewer.plist` and
`~/Library/LaunchAgents/com.wheelchair.machine.plist`. Logs are
`~/Library/Logs/wheelchair/viewer.log` and `~/Library/Logs/wheelchair/machine.log`.
Sudo cards do not work on a Mac. A second Claude account may share the first account's
login; check both accounts using the [Mac checklist](docs/plans/macos-support/MAC-CHECKLIST.md).

### On Windows

Try [Quick install](#quick-install) above; the manual steps below are a fallback.

Run it inside WSL2, which is a real Linux system, so the steps above apply unchanged. This
route is untested. Docker is a poor fit: the agents need your real repos and sign-ins, and
the sudo helper is meant to act on your machine, not on a container.

1. In an administrator PowerShell, run `wsl --install` (Ubuntu) or
   `wsl --install -d Debian`, then restart Windows.
2. Turn on systemd: put this in `/etc/wsl.conf`, then run `wsl --shutdown` from Windows.
   ```
   [boot]
   systemd=true
   ```
3. Inside WSL, install the [dependencies](#dependencies) and sign in to `gh`. Install Tailscale inside WSL, since the installer runs `tailscale serve` there,
   and quit it on Windows: Tailscale traffic breaks when both run at once.
4. Clone wheelchair and your projects under the Linux home folder (`~/...`), never under
   `/mnt/c`. Windows drives are slow from WSL, and git and file permissions misbehave there.
5. Follow [Manual setup](#manual-setup) and [After install](#after-install) above.

WSL shuts down an idle distribution after 15 seconds, which stops the app and every agent
session. Turn that off in `%UserProfile%\.wslconfig`, then run `wsl --shutdown`:
```
[general]
instanceIdleTimeout=-1
```

#### Docker Desktop on Windows

While wheelchair itself runs in WSL2 rather than a container, projects that use Docker Desktop on Windows can run containers from WSL2 (untested; macOS Docker Desktop is not covered here):

1. Open **Docker Desktop → Settings → Resources → WSL Integration** and turn it on for your WSL2 distribution. Once enabled, `docker` and `docker compose` work natively inside WSL2.
2. Keep your project repos under the Linux home folder (`~/...`), not `/mnt/c`.
3. Watch for shared ports and container names: each thread gets its own separate working copy (a git worktree), so two threads running at once will collide unless your Compose setup isolates them. Distinct Compose project names isolate generated container names, while explicit `container_name` values and fixed host-port mappings still collide unless you avoid them or use dynamic/configurable ports.

You do not need the Windows bridge just for Docker Desktop; the bridge is only for native Windows desktop apps or `.exe` tools.

#### Windows bridge

Store-packaged apps such as Windows 11's Notepad, Calculator and Paint hand their windows to processes Windows starts outside the bridge, so `windows`, `shot` and `stop` cannot reach them; use classic desktop programs.

Install Git for Windows on Windows and make sure both it and WSL's git are version 2.43 or newer. The bridge requires WSL interop enabled (the default): `[interop]` with `enabled=true` in `/etc/wsl.conf`. From a thread, ask the lead to run `wc.js win info`; it checks both git versions inside the installed machine service. If it fails, run `wsl --shutdown` from Windows, reopen WSL and check again.

For Unity, install uv on Windows, add the MCP for Unity package to the Unity project and commit it so every Windows copy has it. In Unity, open Window > MCP for Unity and set the transport to Stdio once per Windows user. Each agent opens Unity on its own copy and picks that Editor. See the [MCP for Unity installation guide](https://coplaydev.github.io/unity-mcp/getting-started/install).

For Godot, add Godot AI under Projects → Settings → Tools. Install Godot 4.7 or newer, uv, and the Godot AI add-on at the version shown in the catalog. On WSL, install Godot and uv on Windows. Enable the add-on and turn off Telemetry in its settings. Open the game once, commit the add-on and Godot's changes, and ignore `.godot/`. On WSL, each agent opens Godot on its own Windows copy. On Mac and Linux, open each agent’s checkout yourself.

Windows-side project tools use full `/mnt/c/...` paths to an `.exe`; wrap `.cmd` or `.bat` tools with `cmd.exe /c`. Windows-side tools started by Wheelchair automatically receive `WHEELCHAIR_WINDOWS_PROJECT`, which names the session's Windows copy; a tool run by hand outside Wheelchair needs the variable listed in `WSLENV`. Once conflict refs under `refs/wheelchair/conflicts/` are no longer needed, remove them with `git update-ref -d <ref>`.

### Doing a piece of work

1. **+ New thread**. Pick the machine and the project (a git repository with an `origin`
   remote the machine can fetch; threads branch from its default branch). Save ones you
   use often under "Saved directories"). Type what you want and press **Start**.
2. The lead answers in the thread. Each thread gets its own git worktree and branch, and
   ends in one pull request per changed repository. A later round in it gets a new branch and pull request.
   - **A small fix** (a couple of files): the lead makes it, has it checked, and opens the
     pull request.
   - **Anything bigger**: it offers "Take it into planning?". Press it, or **Keep talking
     first**.
3. **Planning.** The lead maps the code, writes up your idea (**Your idea so far**, each
   bullet removable), asks you to confirm IDEA.md, then asks design questions one card at
   a time. Each question shows the lead's leaning; press an option or type your own answer
   under it. MAP.md, IDEA.md and PLAN.md open from the thread.
4. **Review.** Fresh reviewers that never saw the conversation try to break the plan. With
   **Both families** set there are two, one per family when both have an account free;
   otherwise they share one. You only see the progress line, and a question if a real
   choice comes up.
5. **Approval.** The approval card lists any serious objection the lead overruled, with
   its reason (**Talk about this** to discuss one), and the Ready check: the machine is
   up and on the same version, and the logins work. Press **Start building**.
6. **Building.** A sub-lead runs workers in parallel and a verifier checks the result.
   The progress line shows tasks done.
7. **Done.** The done card says what you can do now, what was left out (each with
   **Start a thread about it**), and links the pull request. The lead never merges it; whether
   the app merges it for you depends on the auto-merge setting and the thread’s checks. See
   [the pull requests page](docs/guide/pull-requests.md) for details. Report a problem in the
   same thread while the pull request is open and the lead
   fixes it there.

### Handing off a thread

See [handing off a thread](docs/guide/handoffs.md) for how to move work to another machine.

### Finding your way

See [finding your way](docs/guide/threads.md) for the app’s navigation.

### What a feature leaves behind

See [what a feature leaves behind](docs/guide/threads.md#what-files-does-a-planned-feature-leave-behind) for its files and state, and [how to open plan documents](docs/guide/threads.md#how-do-i-open-a-plan-document-from-chat) for links in chat and the thread’s Files panel.

### Project MCP tools

See [project MCP tools](docs/guide/projects-and-tools.md) for how to connect tools.

## Pictures

See [pictures](docs/guide/asides-diagrams-mockups.md) for how pictures work.

## Install

```bash
./install.sh
```

This installs the viewer's dependencies, including Chromium and Firefox for its tests. It
also removes the skill and prompt wrappers and the per-turn hook that earlier versions put in
the harness homes. It is idempotent. Re-run it after pulling a change under `viewer/`.

It also writes a few things outside this repo:
- a delimited block in `~/.claude/CLAUDE.md` and/or `~/.codex/AGENTS.md`, which holds the
  diagram-sensitivity setting
- `~/.wheelchair/models`: the GPT model pinned per tier
- `~/.local/state/wheelchair/`: the app's threads, settings, machine registry and the
  machine service's secret
- on a serving systemd machine, the `wheelchair-viewer` and `wheelchair-machine` user
  services, in `~/.config/systemd/user/`; on a serving Mac, launchd services in
  `~/Library/LaunchAgents/`

Only the delimited block is this repo's, so nothing else in those files is touched.

A heads-up line appears before a GPT session runs when Codex knows a newer model than a tier's
pin. `codex/model.sh set <tier> <model>` switches; nothing switches on its own.

## The viewer

A Node server with no runtime dependencies beyond the fonts it serves, bound to `127.0.0.1`. It serves the graphs, a list of
graphs and plans, and a document reader. By hand:

```bash
node viewer/server.js --show path/to/graph.json   # open a graph in the browser
node viewer/server.js --url                       # print the bookmark address
node viewer/server.js --stop
```

A machine can serve the viewer to your other devices over Tailscale: run `./install.sh --serve`,
or `--no-serve` to decline. This runs it as an always-on `systemd` user service on Linux, or a
launchd user service while logged in on macOS, from this checkout's code, at
`https://<machine>.<tailnet>.ts.net/wheelchair/`, which opens the app. Open the bookmark once per
device and it's remembered. `node viewer/server.js --rotate-token` locks every device out again. Everything, including
dragging boxes, works on a phone.

A serving machine is also the hub for the app at `/wheelchair/app/`: threads with a lead
agent, from idea through planning, review, building and checking, driven from a browser or
phone. Agents in every project run without terminals by default. Use the per-machine switch in
**Settings → AI providers** to choose terminals; see the [guide](docs/guide/agents-and-models.md#do-agents-need-terminals)
and [local inspection and Codex takeover](docs/guide/threads.md#can-i-take-control-of-a-native-agent).

`protocol/artifacts.md` has the full format.

## Layout

| Directory | What's there |
|---|---|
| `protocol/` | The rules every stage follows. The single source of truth |
| `viewer/` | The graph viewer and the app's hub: server, pages, tests |
| `machine/` | The machine service that runs agents and manages login terminals, and the diagram dial's writer |
| `install/`, `codex/` | The installer's checks, the GPT model pins, and their test suites |
| `docs/plans/` | One directory per feature: its map, idea, plan and reports. The app's own state lives in `~/.local/state/wheelchair/` |

Every directory that owns a rule has an `AGENTS.md` router saying what it owns and where to go
next. Start at the root one. `CONTRIBUTING.md` has the conventions and validation commands.

## Dependencies

- Claude Code, Codex, Antigravity, Kimi Code and Pi (OpenRouter) are optional harnesses,
  installable from Settings → AI providers. Multiple harnesses let reviews and checks use another family.
- `tmux`, required for account login terminals and for agents in projects that are not enrolled.
- `git` and the GitHub CLI `gh`, signed in, so threads can push branches and open pull
  requests.
- Tailscale, to reach the app from other devices.
- Node 20 or newer and npm, for the viewer.
- Python 3 and curl, for installation.
- Playwright, pinned in `viewer/package.json` and installed by `install.sh`, for the browser tests.
