# Agent runtime updates map

Checked against worktree source at `71faa346540c0e8f7a24e7767a36d4321371ac18`.

```text
Settings -> hub -> selected machine -> install recipe -> local executable
hub timer -> update check -> active-turn scan -> hub machine update runner
tier -> hub model pin -> placement -> machine connector -> CLI model argument
```

## Harnesses

Settings requests installation on a named machine through the hub; the hub proxies GET, POST and DELETE to that machine (`viewer/pages/settings.js:3158`, `viewer/app/routes.js:304`, `machine/service.js:8092`). The machine starts a detached job, runs the connector recipe, checks the executable and optional version command, and records PID, result and log in `~/.wheelchair/installs` (`machine/lib/harness-install.js:10`, `:37`, `:93`, `:116`). Recipes are derived from connector manifests (`machine/lib/harness-recipes.js:4`; `connectors/registry.json:26`). The install route checks for an existing install job but does not check for active agent turns (`machine/service.js:8092`). The Settings row offers Install when absent and shows installed version when available; it retries status after install (`viewer/pages/settings.js:3221`, `:3280`, `:3310`). Per-machine status includes CLI observations and sessions (`machine/service.js:7460`, `:7537`; `viewer/app/usage.js:870`). This install path is user-triggered; it does not itself schedule recurring upgrades.

## Wheelchair update

Auto-update defaults off on the release channel (`viewer/app/settings.js:109`). The hub checks hourly and retries a deferred update every minute (`viewer/app/hub.js:28`, `:198`, `:200`). Its scan counts live, starting, queued or unfinished sessions and active asides across candidate threads, without filtering by machine (`viewer/app/auto-update.js:5`). Automatic updates wait while busy; the manual path permits force after a busy response (`viewer/app/auto-update.js:80`, `:98`). This is a snapshot followed by an apply call, not a machine-side admission lock (`viewer/app/auto-update.js:105`; `machine/service.js:8032`).

The hub targets only its `hub` machine for wheelchair updates (`viewer/app/auto-update.js:30`). That machine fetches main or the published release, verifies ancestry and canonical checkout/service conditions, then starts a detached runner (`machine/service.js:7985`, `:8002`, `:8032`, `:8051`). The runner applies the checkout and executes install.sh (`machine/update-runner.js:75`, `:84`). State is `auto-update-state.json` and log is `auto-update.log` under the machine state directory; pending/deferred state is held by the hub (`machine/service.js:7965`, `:8041`; `viewer/app/auto-update.js:24`). Settings displays the channel, current and target versions, errors and waiting state (`viewer/pages/settings.js:3743`, `:3791`, `:3814`).

## Models

The hub uses role and tier selection to resolve a model and sends it to the selected machine (`viewer/app/balancer.js:12`; `viewer/app/sessions.js:314`, `:398`). Connector launch code supplies that model to the CLI, including Claude, Antigravity, Kimi and Pi (`connectors/claude/machine.js:386`, `connectors/agy/machine.js:444`, `connectors/kimi/machine.js:559`, `connectors/pi/machine.js:223`).

`codex/model.sh` reads local pins from `~/.wheelchair/models`, takes defaults from registry models, and falls back from an unset sub-lead to lead (`codex/model.sh:14`, `:53`, `:191`). GPT, Kimi and Antigravity have distinct discovery paths (`codex/model.sh:236`, `:296`, `:340`); GPT heads-up compares pinned families to newer discovered models (`codex/model.sh:524`). Claude's manifest instead supplies fixed choices including family aliases and exact names, disables model heads-up, and specifies exact defaults (`connectors/claude/manifest.js:39`, `:65`, `:95`). Those aliases are already selectable, but this code does not establish which exact model the provider resolves them to. Settings returns model options and heads-up together (`viewer/app/settings.js:805`, `:875`; `viewer/pages/settings.js:1318`).

## Boundaries and gaps

Harness jobs and executable observations run on each selected machine; model pins and wheelchair update scheduling in these flows run on the hub. The existing active-turn scan is global, so per-machine harness scheduling would need a machine-scoped decision (`viewer/app/routes.js:304`; `viewer/app/auto-update.js:5`, `:30`; `viewer/app/settings.js:875`).

Not checked: Codex CLI argument assembly, detailed version observation and cache lifecycle, a complete search for other automatic harness updaters, the machine's own turn-state derivation, remote Claude model-list sources, or freshness of existing area maps. These gaps prevent treating this as a complete mapping assignment.
