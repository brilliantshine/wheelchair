# Map: update-related runtime

Checked against: `bcd70f91baa76fa3e0160dd07aa571eca441c055` (origin/main).
Files covered: `viewer/pages/settings.js`, `viewer/app/settings.js`, `viewer/app/state.js`, `viewer/app/routes.js`, `viewer/app/diagram-sensitivity.js`, `viewer/app/machine-client.js`, `viewer/app/ready.js`, `viewer/app/hub.js`, `viewer/server.js`, `machine/service.js`, `machine/API.md`, `install.sh`, `install/guard.sh`, `README.md`, `.github/workflows/macos.yml`.

```text
Settings page -> hub settings routes -> settings.json
                                    -> machine client -> machine service
manual pull -> install.sh -> dependencies and machine state -> service restart
service boot -> capture commit -> machine status -> hub readiness comparison
```

Settings categories and blocks are assembled in the page, which loads `/settings`, polls revisions every five seconds, and refreshes domains independently (`viewer/pages/settings.js:10`, `viewer/pages/settings.js:195`, `viewer/pages/settings.js:3526`). The hub describes settings at GET `/settings` and accepts validated preference edits through PUT `/settings/preferences` (`viewer/app/routes.js:413`, `viewer/app/routes.js:552`). Defaults and normalization are explicit; updates normalize and validate within the settings file's atomic read-modify-write queue, then bump its revision (`viewer/app/settings.js:67`, `viewer/app/settings.js:284`, `viewer/app/settings.js:486`, `viewer/app/state.js:244`). A new persistent field must survive that normalization and description path.

The hub reads `machines.json`, resolves the local `hub` alias, and sends HTTP requests to each registered host and port using its machine secret (`viewer/app/state.js:214`, `viewer/app/machine-client.js:62`). The machine distinguishes hub-secret routes from session-token agent routes (`machine/service.js:598`; `machine/API.md:4`). Diagram sensitivity demonstrates parallel fan-out with per-machine errors and partial success (`viewer/app/diagram-sensitivity.js:15`).

The viewer snapshots its checkout's HEAD at boot and passes it to the hub (`viewer/server.js:2098`, `viewer/server.js:2129`, `viewer/server.js:2200`). The machine resolves its root from its own script and snapshots HEAD at process construction; `/v1/status` returns that version under hub authentication (`machine/service.js:50`, `machine/service.js:323`, `machine/service.js:1949`, `machine/service.js:2303`). Readiness compares exact boot commits and fails closed for an unknown hub version; an unreachable machine is reported separately (`viewer/app/ready.js:11`, `viewer/app/ready.js:29`). Pulling files without restarting leaves the running version unchanged.

The documented update step is to pull separately and rerun `./install.sh` after viewer changes (`README.md:203`). The installer does not perform a pull: it guards its own checkout, checks prerequisites, stops a stale viewer, installs npm dependencies and both browsers, updates harness state, and initializes machine credentials and registry if absent (`install.sh:6`, `install.sh:11`, `install.sh:111`, `install.sh:174`, `install.sh:190`, `install.sh:210`). The guard rejects linked worktrees and the worktree directory unless explicitly overridden, because machine-wide files embed checkout paths (`install/guard.sh:1`). On a serving Linux system it writes and restarts both user units; on macOS it bootouts and bootstraps both LaunchAgents (`install.sh:373`, `install.sh:446`). Service configuration depends on serving support and a Tailscale origin; absent a prior decision it can prompt or leave serving unconfigured (`install.sh:416`, `install.sh:565`). Systemd uses `KillMode=process` for the machine; launchd uses `AbandonProcessGroup` (`install.sh:400`, `install.sh:463`). The machine can recover missing records for live tmux sessions but recovered records have no token (`machine/service.js:576`). The installer only hints about the separately installed root sudo helper (`install.sh:131`).

The sole checked workflow runs macOS checks on PRs and pushes to main and has read-only contents permission; it does not publish releases (`.github/workflows/macos.yml:1`). Local fetched tags include `v0.1.0`, `v0.2.0`, and `v0.3.0` (observed with `git tag -l`); a tag alone does not establish a release selection or publication policy.

Not checked: GitHub release objects or remote tag completeness, all historical commits, external deployment configuration, and behavior of every active session type across a restart.
