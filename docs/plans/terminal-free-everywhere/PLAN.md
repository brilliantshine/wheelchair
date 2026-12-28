---
slug: terminal-free-everywhere
status: verifying
created: 2026-12-27
---

# Agents run without terminals everywhere

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves.

## Open Questions

None open.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | An agent without a terminal gets a shell only on an account in Bypass mode (`machine/lib/native/selection.js:16-24`). Bypass is the default | What agents on an Auto account should do after the switch: stay on terminals, or run without a shell | yes | Moot. No agent the app starts is on Auto: settings force Bypass (`viewer/app/routes.js:989`, `viewer/app/sessions.js:1087`). See D5 |
| W2 | Shell commands run as `/bin/bash -c` with the machine service's environment, so a person's login setup (nvm, pyenv, direnv) may be missing (`machine/lib/native/shell.js:80-95`) | Load the login environment once, and how terminals get theirs today | yes | Settled by D6 |
| W3 | Shell jobs have no input and end with the turn; dev servers do not outlive a turn | Whether anything beyond a clear instruction to the agent is needed | yes | Settled: guide and agent text say dev servers end with the turn |
| W4 | Turning the setting off strands threads: a native lead, its helpers and its restarts stay pinned native but can no longer launch (`selection.js:289-304`, `viewer/app/start-problems.js:19-34`) | A way back that lets the next lead restart use a terminal, without replaying uncertain messages | no | Section 3: leads follow the switch, helpers their starter |
| W5 | A multi-repo terminal lead cannot restart into native: it lacks a recorded workspace owner (`selection.js:153-174,209-227`). Assistant and project lead restarts need a native source (`selection.js:256-269`) | Running threads of these kinds must also move over at restart | no | Section 4: terminal sources accepted |
| W6 | After the switch, a running thread's terminal lead cannot start any helper until it is restarted ("Restart the lead first", `viewer/app/balancer.js:215`) | Whether such a thread keeps terminal helpers until its lead restarts, or is asked to restart | no | Settled by D7 |
| W7 | Projects match by exact configured path, and unmentioned role flags stay off (`selection.js:9-14,403-490`) | What "on by default" looks like when `native_runtime` is absent, and what happens to an existing hand-written block | no | Section 1 |
| W8 | Six machine test files, plus the shared service fixture used by about 165 test bodies, assume terminals when nothing is configured (MAP.md, Tests tied to the current default) | Keep terminal fixtures explicit rather than rewriting each test | no | Section 10 |
| W9 | Docs that call this a pilot or tell people to set flags by hand: `machine/API.md:497,523-553`; `docs/guide/threads.md:102,264,268,342,381,397,407-413`; `docs/guide/agents-and-models.md:13,41,71-81,100`; `docs/guide/assistant-and-project-lead.md:175`; `docs/guide/README.md:9,101,128`; `protocol/app/cards.md:266,284`; `protocol/app/cards-lead.md:500`; `protocol/app/lead.md:479`; `protocol/tools.md:131-133` | Update with the change | no | Section 10 |
| W10 | An older AI program than the minimum (Codex 0.178.0, Claude 2.1.348, Kimi 2.10.1, Antigravity 1.5.31, Pi 1.10.0) cannot run without a terminal | What a machine with older programs does on update | no | Section 5: round 4's card, plus the switch as a way out |
| W11 | A fresh install writes `machine.json` without `native_runtime`, and an update leaves an existing file alone (`install.sh:210-230`), so the default must live in code, not in the installer | Covered by W7's design | no | Section 1: the default is in code, no installer change |
| W12 | Ordinary native builds do not need bubblewrap; only the old isolated check does (`machine/API.md:533-540`). Nothing installs it | The default must not depend on it | no | Section 1: no sandbox |
| W13 | Updating the hub's machine is not shown to update a second machine such as WSL | A new hub with an older machine, and the reverse, must keep starting agents one way or the other | no | Section 5: as today, the hub waits until that machine is updated |
| W14 | Mac checks run only the native unit tests. The closest whole scripted build is `viewer/test/app-planning-remote-single.test.js` with `test-support/native-planning.js`. Intel Mac takes about 10 of its 30 minutes | Add it to the Mac checks, and confirm it passes there | no | Section 9 |
| W15 | Problem reports omit the runner's `fault` and `stopped` rows, start errors and the text of start problem cards (`viewer/app/problem-report.js:13-52,339-364`; `machine/lib/native/runner.js:220-238,371-386`). The reasons are fixed labels, but `owner.json` beside them holds a key and paths | Add only the fixed reasons, exit code or signal, and never `owner.json` or an AI program's own output | no | Section 8 |
| W16 | No real WSL build without terminals has been run; round 3 tried tools there only | A real build on WSL before the WSL default is on | no | P5, required before merge |
| W17 | Claude is given an explicit tool list without `Agent` or `Skill`, and `--strict-mcp-config` drops personal servers (`connectors/claude/native.js:16-23,88-89`). A helper's text would pass through the same event reader as the lead's (`connectors/claude/native.js:62-69`) | How each AI exposes helpers, skills and personal servers in the mode Wheelchair uses, tried on the installed versions; helper text and activity must not be taken for the lead's | yes | Tried; see Trials below and D8 |
| W18 | Pi runs with `--no-extensions --no-skills` (`connectors/pi/native.js:312-316`). Codex reads its own config, so it may already load personal servers; not confirmed | Same trial as W17 | yes | Tried; see Trials below and D8 |
| W19 | Installed on hearth: 14 personal Claude skills; one personal Codex tool server (Linear); Claude's Linear entry belongs to the home folder only, so terminals in projects do not load it. Antigravity's personal servers could not be read | Whether a trial can use them | no | No: D4, trials use throwaway ones |
| W20 | Claude and Antigravity read-only helpers have no web access without a terminal (`connectors/claude/native.js:88-89`, `connectors/agy/native.js:14-19`), which matters most for researchers | Compare with the terminal launch and match it | no | Settled by D10 |
| W21 | No Open terminal button and no app-triggered compaction (`machine/service.js:4193`) for these agents | Whether the app needs compaction for long threads, given each AI compacts by itself | no | No app compaction; each AI compacts itself. Check Once Built row 1. Amended by D23: the saved limit still applies |
| W22 | Terminal Claude also loads the tool servers connected to the signed-in Claude account (Google Docs, Quantiiv and others on the work account). `--strict-mcp-config` drops these too | Whether they count as personal tool servers under D3; Claude has a setting that turns them off | yes | Settled by D9 |

### Trials, 2026-12-28, installed versions on hearth

Run by the lead in throwaway folders with throwaway skills. No personal or account server was called.

| AI | Helper | Skill |
|---|---|---|
| Claude 2.1.358, stream-json | Works with `Agent` in `--tools`. The lead chose Haiku and the helper ran on it. Every helper event carries `parent_tool_use_id`; the lead's do not. In the background, the turn's `result` arrives and Claude then starts a second turn by itself with a second `result`. `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` kept it in the foreground with one `result` | Works with `Skill` in `--tools`. A skill with `allowed-tools: Bash, Write` did **not** gain either tool |
| Codex 0.180.0, app-server | Works today. The helper has its own `threadId`, which the receive code already ignores. It did not get Wheelchair's own tools. Its shell is `/bin/bash -lc` | Loaded a project skill |
| Kimi 2.11.0, ACP | Works in the test client. One tool call on the lead's own session; the helper's words stay inside that call's updates and never arrive as lead text | Loaded a project skill; the call is titled `Skill` |
| Antigravity 1.6.4, ACP | Works in the test client. `invoke_subagent` returns at once, the AI waits, and the prompt ends only after the answer | Loaded a project skill |
| Pi 1.10.0, RPC | None built in | `--skill <folder>` loads a skill while `--no-extensions` stays on |

**Interrupting a lead while its helper runs.** Claude, Kimi and Antigravity: the turn ends at once and
nothing of the helper continues. Codex: the helper was still running 20 seconds later.

**A throwaway tool server** was called in every AI. Claude: `--mcp-config` plus `mcp__<name>__*`. Codex: from its own
config, in full access; its read-only mode refuses the call. Pi: only with `-e builtin:mcp -e builtin:codemode` and
`codemode` in `--tools`. Kimi and Antigravity: passed in `session/new`; their project-level files alone were not enough.

**Login environment.** `bash -i -l -c` with output between markers took about 50 ms and read both `.profile` and
`.bashrc`. Writing to a separate file descriptor failed. zsh is not installed on hearth, so it is untried.

Not tried: Wheelchair's own receive code with any of these; Kimi or Antigravity asking permission for a helper
(neither asked); a personal server that needs a sign-in.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The live thread fe85c7628f70 (splitting large files) was asked about in round 1 and the answer was to keep the plan as it is. It still has no plan | An overlap already asked is not asked again | defaulted |
| D2 | Settings gets a switch per machine for going back to terminals, shown for every machine (Linux, WSL, Mac). New agents follow it right away; a running thread follows it when its lead restarts | One tap to recover on any machine, for about the cost of a Mac-only switch (card 6b11d908) | user |
| D3 | Built-in helper agents, Claude and Pi skills, and personal tool servers all work before the switch, wherever a trial shows the AI supports it safely; any that cannot is told to Collin before the build | Friends would lose them silently in an automatic update (card f98843e7) | user |
| D4 | No trial or test uses Linear. Collin wants it gone from hearth, along with Claude skills unrelated to Wheelchair; that cleanup is separate from this plan's code. Trials use a throwaway tool server and skill | Collin's words on card f98843e7 | user |
| D5 | Nothing is built for Auto permission mode. A request that asks for it keeps today's rules | The app never uses it | defaulted |
| D6 | The Wheelchair shell runs commands in a login shell (`-lc`), with the session's own Wheelchair variables applied after it | Codex already runs its own commands with `/bin/bash -lc`, and login files are where nvm, pyenv and similar are usually loaded. Exact shell (bash or the person's own) is settled in the Spec | defaulted |
| D7 | After the switch, a thread whose lead is still in a terminal keeps starting terminal helpers until that lead restarts. One family of agents is never mixed | The idea says a thread moves when its lead restarts, and a thread must not stop working because of an update | defaulted |
| D8 | Helpers: Claude gets `Agent`, in the foreground only; Codex needs no change; Kimi's and Antigravity's own helper calls are recognised by exact name; Pi has no built-in helper and keeps reading code itself. Skills: Claude gets `Skill`, Pi loses `--no-skills`. Personal tool servers: Wheelchair reads the person's own config and passes them the way it passes project servers, where the AI does not already load them | Trials below | defaulted |
| D9 | Tool servers connected online to a Claude account are left out of agents without terminals | Agents move between accounts, so these tools would come and go mid-project (card 62cf0a83) | user |
| D10 | A reading helper without a terminal gets the same web search and fetch its terminal version has, for each AI | Same access as today, no more | defaulted |
| D11 | Replaces D6. The login environment is read once per agent, from an interactive login shell, and applied under Wheelchair's own variables; commands still run with `bash -c` | A login shell per command could overwrite Wheelchair's variables and pays its cost each time; most tool setup sits in interactive files | defaulted |
| D12 | Corrects D8. Codex helpers need a change: they are interrupted with their lead. Kimi, Antigravity and Claude get personal servers passed by Wheelchair; Codex and Pi load their own | Trials above | defaulted |
| D13 | Pi reviewers get no personal tool servers. Collin is told at approval | That role is read-only and any server might write | defaulted |
| D14 | A handover after a usage limit follows the machine's switch, like any other new lead | One rule for every lead start | defaulted |
| D15 | Hearth's hand-written `native_runtime` block is ignored, not deleted | Deleting it would break going back to an older version | defaulted |
| D16 | Each machine decides the default itself and trusts the project path the hub sends, instead of the hub sending a project list. Alternative weighed: a second list of projects on each machine | A second list can go stale and would make new projects wait | defaulted |
| D17 | No mockups: the only new thing on screen is one switch with a line of text, in the style of the ones already on that page | Too small to need a drawing | defaulted |
| D18 | The hub's per-machine `required_native_protocol` setting is ignored too, like D15's block | It would override the switch D2 promises; hearth has it set | review-round-1 |
| D19 | Codex and Pi start with the machine service's environment, minus their own sign-in variables, whenever they may load personal servers (full access), as the other AIs do when Wheelchair passes them servers. Everyone else keeps the small environment | D3 promises the person's own servers work, and many need an exported variable. The same agents' shell already has this environment, so it is no new reach | defaulted |
| D20 | Codex loads the person's own tool servers in every role, including assistants and project leads, as on main. Wheelchair's rule about which roles get personal servers covers the other four AIs. No code change; the guide says so. Codex sessions without full access keep the small environment (D19), so a server there that needs an exported variable may not start | A trial on codex-cli 0.180.0 with a read-only sandbox and approvals off started the server from `config.toml` and its tool call succeeded. The hub starts every Codex role, special ones included, with `codex_mode: unrestricted`, which means Codex's own full access both in a terminal (`connectors/codex/machine.js:600`) and without one (`lead.js:363-371`); main has the same lines, so this change adds no access. Section 6 says those roles keep today's tools | defaulted |
| D21 | Text only, no behaviour change: `protocol/app/project-lead.md` and `docs/guide/assistant-and-project-lead.md` stop saying that a project lead's Codex helper has an enforced read-only mode. Claude and OpenRouter helpers get only reading tools; a Codex helper is told only to read | The hub starts every Codex role with full access, as on main (D20). Locking Codex helpers down is a separate change | defaulted |
| D22 | Text only, no behaviour change. The guide and `project-lead.md` say what is true: Codex has full access in every role and loads the person's own servers in each, so no Codex role is called read-only; personal servers see the machine service's environment, not login files or that AI's sign-in variables; Codex agents without Wheelchair's full command access load them with the small environment. Check Once Built row 3 drops "in read-only mode" | Those words were wrong (D19, D20, D21) | defaulted |
| D23 | Amends W21. The compaction limit saved in Settings also applies to agents without a terminal. Claude and Codex get it at launch (section 6, T11). T12 showed Antigravity can be compacted too, and the lead chose to build it: its adapter compacts at the end of a turn that passes the limit (T13), under the seven rules in section 6 | W21 ruled out the app starting a compaction; it never decided to drop the saved limit. Terminal launches use it, native ones ignored it, and this change moves every project onto them | lead |

## Spec

Short paths: `selection.js`, `lead.js`, `shell.js`, `runner.js`, `owners.js`, `documents.js`, `tools.js` are in `machine/lib/native/`; `service.js` is `machine/service.js`; `<cli>/native.js` is in `connectors/`; hub files are in `viewer/app/`. Line numbers are at commit 09b213c7d.

How a start decides whether it uses a terminal:

```mermaid
flowchart TD
  A[an agent is asked for] --> B{lead or helper?}
  B -- helper --> C[same kind as the agent that started it]
  B -- lead: new, restarted or taking over --> D{this machine's switch in Settings}
  D -- terminals --> E{earlier leads confirmed stopped?}
  E -- no --> F[refuse, try again in a minute]
  E -- yes --> G[start in a terminal]
  D -- on, the default --> H{is an AI ready to run without one?}
  H -- this AI --> I[start without a terminal]
  H -- another AI --> J[use the next AI in the order]
  J --> I
  H -- none --> K[wait, with a card saying why]
```

### 1. The default

**Rule.** `selection.js` alone answers "is this project on" and "does this start use a terminal". Everyone else asks it or reads status.

- `configured()` with no `native*` startup option returns one constant, `INSTALLED`: every project, required, children, planning, special, builds, worker writes, build merges, documents `@thread`, every CLI whose connector has `native`. No sandbox, so no bubblewrap.
- A new flag `nativeEveryProject` makes `enrolled(options, project)` true for any non-empty absolute path. `commandAccess` treats it as the shell grant too. It is a flag, not a `'*'` path, because `sessionProject` returns a string scope as a project (`selection.js:44-45`).
- `native-inventory.js:270` must ask `selection.js` instead of reading the option.
- **Registered projects.** The hub owns registration. It checks the folder and saves the project when a person starts a thread (`threads.js:296-328`), and refuses disconnected ones (`projectAdmission`). The machine starts agents only for hub-authenticated requests, and `selection.js` still checks checkout, branch, parent and group. So an unregistered folder gets no agent, and a new project needs no restart.
- **Symlinks.** No configured path is compared; `matchesCheckout` already compares real paths (`selection.js:135-144`). A moved project fails as in a terminal.
- **Hand-written block.** `native_runtime` in `machine.json` is left in the file but no longer read, with one log line. Hearth's one-project list stops limiting it; its `sandbox` value is not used by full-access agents.
- **Hub setting.** `required_native_protocol` on a machine's record in the hub's `machines.json` is retired the same way: `machine-client.js` no longer reads it, so it cannot override the switch. Hearth has it today. `native-inventory.js --fleet` stops reading it too, and no longer reports a machine without it as blocked. The machine's inventory says `enrolled: false` while its switch is on terminals, so that machine still shows as blocked; the fleet test in `native-runner.test.js` covers both. Only a requirement in one start's own body picks `/v1/native/sessions`.
- **Startup flags** (`--nativePilot…`) stay for tests and smoke scripts, and win over the default and the switch. Smoke scripts that write a block move to these or to the default.

The machine decides, not the hub, so new projects work at once. It trusts the hub's path, as terminal starts do.

**Test:** `machine/test/native-providers.test.js`: no block; an old block naming another project; a second project without restart; a symlinked path; all five AIs.

### 2. Mac and WSL gates

The default is one constant with no platform test. **The pull request does not merge until both gates pass.** Nothing ships before that, so there is nothing to remove later.

- **Mac:** the Intel job on the pull request, plus one manual "Run workflow" on the branch for Apple Silicon, which pull requests skip (`ci.yml:29`).
- **WSL:** the build below, on the final code commit. A later change to `machine/` or `connectors/` repeats it.
- **If one cannot pass,** add `defaultTransport()`, returning `terminal` there, and tell Collin. The switch can still turn that machine on by hand.

**The WSL build must:** run from a separate clone, never the installed one; use `test-support/smoke/native-build-live.js`, whose fixture has its own state, hub, port and stand-in `tmux` (`viewer/test/helpers/real-machine.js`); set no `native_runtime` block and no `required_native_protocol` in its hub record (the script sets both today, and asserts the second), so the *default* is tested, and assert each agent's saved `transport` instead; complete lead → sub-lead → worker edit, test and commit → merge → verifier → report; run one command that needs the login environment; and leave no process behind. The live `machine.json` hash, session list and service PID must be the same before and after. The script expects a `personal` Claude account folder (`native-cli-profile.js:44`). If WSL has none, point it at an account already signed in there.

### 3. The way back (D2)

**Stored** as `agent_transport: "terminal"` in that machine's `machine.json`; absent means without terminals. Older services keep unknown keys (`service.js:1230-1238`).

**Route.** `GET/POST /v1/agent-transport`, hub secret only, `{transport: "native"|"terminal"}`. It saves the file first; if that fails nothing changes. Status gains `agent_transport`. The hub stores nothing.

**Settings → AI providers**, under the machine picker: a switch, **Run agents without terminals**.

- On: "New agents on *hearth* run without terminals."
- Off: "New agents on *hearth* use terminals. A running thread changes when its lead restarts."
- Offline, disabled: "*hearth* isn't reachable."
- Older machine (no status field), disabled: "Update Wheelchair on *hearth* to change this."

**One rule for every start** (`selection.transport(service, input)`, decided once in `startNamed` and passed to `startIn`, replacing the `required()` calls at `service.js:2667,2832`):

| Start | Uses |
|---|---|
| Any lead: new, restart, crash restart, handover, assistant, project lead | the machine's switch |
| Any helper | whatever its starter uses, whatever the switch says |
| Helper with no recorded starter | terminal, as today |

- **Off, then:** new threads use terminals. A lead without a terminal keeps running, keeps its command line, and starts helpers the same way. Its next restart, crash restart or usage handover gives a terminal lead. Switching back is the same path in reverse.
- **Hub's view.** On a machine that reports `agent_transport`, `nativeStart` says `required` for a helper only when its starter has no terminal, and for a lead only when the switch is on (`native_starts.default` reports that). So a terminal lead's helpers get no native checks and no pin.
- **Fresh status.** The hub route that forwards the switch calls `usage.clearCache(hub)`. `harnesses.js` returns `agent_transport` per machine and reads `native_starts.default` where it reads `projects` today.
- **Pins.** `required()` stops pinning lead restarts to native (`selection.js:298-300`); children stay pinned to their parent. In the hub, `nativeStart` drops its "latest lead" pin, since the switch now decides for leads.
- **Hub restarts and handovers** (`live-restart.js:1307,1728,2035`; `succession.js:197,236,1101-1124`). `replacementProtocol(status, lead)` in `start-problems.js` returns 1 only when the current lead has no terminal and the switch is on, otherwise null. When it is 1, today's path is unchanged: `checkNativeSource` runs and the start is pinned. When it is null, in either direction, `checkNativeSource` is skipped and `replacementProtocol` adds no pin of its own; the machine picks by its switch. Placement may still pin any lead start while the switch is on, as it does for new leads, and the machine accepts a move from a terminal pinned or not. A terminal lead must never go through `checkNativeSource`, which knows only leads without terminals. The value is read again before the stop and in the launch body.
- **Version check before the stop.** A gated restart of any live lead runs `checkMachineCompatibility` before it stops the lead, not only for a lead without a terminal. A mismatch leaves the lead running.
- **Never two leads.** Before a terminal lead starts, the machine requires every earlier native lead of that thread to be confirmed stopped, using `isStopped` (`selection.js:156-163`), or refuses with "The previous lead is still running. Try again in a minute." A handover is the exception: its candidate starts idle behind the existing fence (`service.js:867-901`).
- **Messages.** No new code. Unsent ones move to the new lead; one with an unresolved receipt stays with the old lead and is never resent (`lead-input.js:142-149`).
- **A pinned request for a lead on a machine set to terminals is refused (409), never started in a terminal.** This happens only if the switch changes mid-restart.

**Tests:** machine: the table above both ways; a native lead not confirmed stopped blocks a terminal one; a running native lead still runs a command after the switch. Hub: a terminal lead starts a helper with the switch on; a machine record with the old hub setting still follows the switch; with status already cached, turning the switch off through the hub route shows in Settings and in the very next lead start; a gated restart on a machine of another version leaves the lead running; live restart, gated restart and handover from native to terminal and back; an uncertain message is not resent.

### 4. Running threads (D7, W5)

Helpers follow their starter, so a terminal lead keeps terminal helpers. "Restart the lead first" (`balancer.js:215`, `selection.js:364`) goes from both. Moving terminal → native, by source:

| Source | Change |
|---|---|
| Multi-repo lead | `startNamed` calls `checkRestart` for every lead restart that `transport()` sends native, pinned or not (`service.js:2548` does it only when pinned, and handover sends no pin). `checkRestart` also accepts a saved **terminal** lead of the same thread, live or stopped, whose group, folder and branch give the same `workspace()` value, and `select` drops its own need for the pin. A group lead restart going native also refuses a missing member checkout instead of creating one; that check moves from the pin to the `transport()` answer (`service.js:2023`) |
| Assistant, project lead | the source test at `selection.js:261-266` also accepts a terminal lead of that thread and kind, and for a project lead the same project |
| Multi-repo project lead | checked as a special start before the group rules; needs the project on and the same primary. Its folder has no thread branch. If T1's fixture shows its tools do not work across a group, `transport()` returns `terminal` for this kind and Collin is told |
| Crashed terminal lead | also counts as stopped when `tmux` answered and does not list it |
| Existing plan | `resumeAssignment` works in the group's primary checkout, and `buildStartBody` sends `resume_plan` for groups too (`sessions.js:1056`). `IDEA.md` alone is enough. In a usage handover the old lead is still live: `buildStartBody` sends `resume_plan` when the lead being replaced is a terminal one, live or not, and the machine accepts that live lead when the start is its handover candidate. If the handover is dropped, the saved assignment stays and a later start reuses it. A plan it cannot adopt is logged and leaves the lead without an assignment; it never fails the start |

**Test:** one restart test per row, plus a terminal → native handover with a plan, after which the new lead starts a mapper; groups also by handover; on the real-machine fixture for groups and specials.

### 5. Mixed versions

The hub already refuses to start or restart agents on a machine running another version, until that machine is updated (`sessions.js:1316-1320`, `live-restart.js:312`). That stays, and a running agent there keeps running. So this update cannot mix rules, and no start needs translating between versions.

Status gains `agent_transport`, `native_starts.default` (kinds as today) and keeps `native_starts.assistant`; the per-project map goes, and the hub reads only `default`. A status without `agent_transport` only disables the switch in Settings.

**One request, one agent:** the choice is made after the name is reserved and saved on the session. A retry joins or returns that session (`service.js:2555-2600`), even if the switch changed.

**Old AI programs (W10):** no terminal fallback. The next AI in the order is used, or the start waits with round 4's card and its **Update** button. The card gains one line for `too_old`: "Or turn off Run agents without terminals in Settings → AI providers."

### 6. Extras

Every row below was tried on the installed versions (Trials, above).

**Helpers and skills**

| AI | Helper | Skills | Change |
|---|---|---|---|
| Claude | `Agent`, foreground | `Skill` | add both to `ownTools('full')`; set `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` for the AI program only, not the shell |
| Codex | built in | loads its own | stop helpers with the lead (below) |
| Kimi | `Agent` | `Skill` | add both exact names to `ownTools('full')` |
| Antigravity | `invoke_subagent` | loads its own | add that name to `ownTools('full')` |
| Pi | none | on | drop `--no-skills` |

- **Text.** `claude/native.js` `receive` returns early for any event with a non-null `parent_tool_use_id`, before the turn, text and failure handling (lines 57-76). Otherwise a helper's words become the lead's. Codex ignores other thread IDs for text (`codex/native.js:118`); ACP helper text stays inside its tool call.
- **Kimi's name.** The call starts with the title `Agent` and later updates rename it ("Launching coder agent: ..."). The name is taken from the call's first event, by call ID, and used if a later permission request carries the new title. A title never seen first as an exact allowed name is refused.
- **Activity.** `isProviderEvent` still counts helper events, so a long helper does not look idle.
- **Codex helpers stop with the lead.** Today a Codex helper keeps running after its lead is interrupted. `codex/native.js` records each other thread's active turn from its `turn/started` and drops it at its `turn/completed`. Only that bookkeeping reads them. When the lead's turn is interrupted, or completes in any way, it sends `turn/interrupt` for each one still active. A helper that starts after the lead's turn ended is interrupted at once. A refused or unanswered helper interrupt never fails the lead; Stop still kills the whole process group.
- **The other AIs** end their helpers on interrupt by themselves.
- **Authority.** A helper uses its parent's connection, so it has at most the parent's Wheelchair tools, only in that turn. Its unlisted tool requests are refused like the lead's. A skill's own tool list adds nothing; a skill that needs a command is run through `wheelchair_shell`, and the instruction text says so.
- **Web (D10).** `selection.js` gains `ownAccess(options, facts)`: `helper` for a project lead's researcher, otherwise what `commandAccess` returns. `commandAccess` itself stays null for that helper, so it gains no command line. `lead.js` saves it as `config.ownAccess`, and every `ownTools(...)` call takes it (five connectors, `runner.js:89`, `tools.js:295`). For `helper`, Claude gets `Read,Grep,Glob,WebFetch,WebSearch`. Kimi and Antigravity refuse this role in a terminal, so they get nothing new. Codex and Pi are unchanged.
- **Instructions.** `tools.js` ("Built-in helper agents are unavailable") becomes per AI. Where `ownTools` has a helper, and for Codex: "You can use your built-in helper (*name*) as your scout. Wait for it before ending your turn." Pi: "This AI has no built-in helper. Read code yourself." `settings.js:302-310` gives Pi the same text instead of a scout model. Sessions without `full` access keep today's text.

**Personal tool servers.** Codex and Pi load the person's own file themselves. Claude, Kimi and Antigravity get the entries from Wheelchair, the way project servers are passed today. For Claude that keeps strict mode, so online account servers stay out (D9). One module, `machine/lib/personal-tools.js`, reads the files and returns names and entries. It never logs values.

| AI | File read | Loading |
|---|---|---|
| Claude | `.claude.json` in the session's account folder (as in a terminal), else `~/.claude.json`: `mcpServers`, and `projects[<project>].mcpServers` | passed with project servers on file descriptor 3, approved as `mcp__<name>__*`. `<project>` is the project folder; an entry for the worktree's own path also counts |
| Codex | not read | loads `config.toml` in `CODEX_HOME` itself. Wheelchair's are `project_...`, so names stay apart |
| Pi | not read | add `-e builtin:mcp -e builtin:codemode`, and `codemode` to `--tools`. Both are needed: servers are reached through `codemode`. Add `--approve` for the project's `.pi/mcp.json`, except for project leads and their helpers |
| Kimi | `mcp.json` in `KIMI_CODE_HOME`, else `~/.kimi-code` | passed in `session/new` `mcpServers`. A permission request is approved when its title is `mcp__<name>__<tool>` for a passed `<name>` |
| Antigravity | `~/.gemini/config/mcp_config.json` | passed in `session/new` `mcpServers`, approved through the `ServerName` rule (`native-acp.js:21-24`) |

- **Doubled names in Antigravity.** If it also found the same server itself, it adds `_` and eight hex characters to `ServerName`. The rule accepts a passed name with exactly that ending. `wheelchair` itself keeps exact matching.
- **Who:** every agent with `full` access, including mappers, designers and reviewers, as in a terminal. This is separate from project servers, which keep their own role list (`project-mcp.js:9`) and stay unsupported on Kimi. `native-acp.js` treats passed personal names on Kimi as it treats project names on Antigravity, in `session/new` and in permission requests. Pi reviewers are the exception: they get `--no-mcp`: any server might write, and that role is read-only. Assistants and project leads keep today's tools.
- **Clashes:** the person's project entry, then the project's own servers, then the person's general entry. `wheelchair` and `wheelchair-private-tools` stay reserved.
- **Sign-ins:** never copied. A server needing sign-in shows as failed; the person signs in with the AI's own command.
- **Entries a session cannot carry** (a transport the AI does not take in `session/new`), an unreadable file or a bad entry are skipped and named in the existing project-tools problems; the agent starts. Servers from Claude plugins are not carried; the guide says so.

**Compaction limit (D23).** The limit saved in Settings reaches Claude and Codex agents without a terminal, by the same means as in a terminal. `lead.js` carries the session's saved `compaction_limit` into the native config. Claude gets `--autocompact <n>`. Codex gets `model_auto_compact_token_limit` in the `config` of `thread/start` and `thread/resume`, beside `mcp_servers` and the writable settings, which do not change. It holds for new and resumed conversations. With no limit set, nothing is passed. Kimi and Pi have no such setting. Kimi and Pi change in nothing.

**Antigravity's limit (D23).** The hub sends the saved limit at start, as for Claude and Codex. The shared ACP adapter applies it for Antigravity only: when a turn ends with the context at or over the limit, it sends the bare prompt `/compact` and reports the turn finished only when that is over. Until then the agent is still in its turn, so queued messages wait as usual.

1. At most one compaction per real turn. If the context is still over the limit, carry on; the next real turn may try again.
2. Only after a turn that completed normally, never one that was stopped, failed, was refused a tool or hit a usage limit.
3. Stop during the compaction cancels it. Then, and when the compaction fails, is refused or passes its time limit, the turn ends with its original result. The time limit comes from the live measurement, with plenty of room.
4. If the agent dies during the compaction, the finished turn's reply stays in the chat and its message is not sent again. The existing handling of an agent that dies before its turn ends covers this; a test proves it.
5. An agent whose turn ends in a saved report (`config.saveReport`: reviewer, verifier, researcher) is not compacted.
6. With no limit set nothing changes, and nothing changes for an AI without this setting.
7. The Settings note is true for both: in a terminal a change applies at the next idle turn; without one, when the agent next starts.

The `/compact` prompt, its notices and any text from it stay out of the chat and out of the turn's reply.

**Tests:** `native-providers.test.js`: helper frames through the real receive code; a Codex lead interrupted with one helper active, one already finished and one starting late; Kimi's renamed call; Antigravity's doubled name; arguments per AI and role. `viewer/test/app-native-special.test.js`: a project lead's Claude researcher, started for real through `lead.js`, has `WebSearch` and `WebFetch` and no `wheelchair_shell`. A new `machine/test/personal-tools.test.js`: formats, clashes, unreadable files, no value in any log.

### 7. Shell environment (D11)

On an agent's first command, `shell.js` reads the login environment once and keeps it in memory for that agent. Running a login shell for every command would let login files overwrite Wheelchair's own variables, and would cost their time each time.

- **Shell:** the person's own login shell if it is `bash` or `zsh` (`os.userInfo().shell`, since a Mac service may lack `SHELL`), else `/bin/bash`. Commands still run with `/bin/bash -c`.
- **How:** `<shell> -i -l -c`, with no input and in its own session, runs Node, which prints `process.env` as JSON between two random markers. It is interactive because nvm and similar usually sit in `.bashrc` or `.zshrc` behind an "interactive only" check. Text that startup files print outside the markers is ignored.
- **Parts kept apart.** `lead.js` merges everything into one `config.shellEnv` today (lines 372, 398). It becomes `{service, session}`: `service` is the machine service's environment, `session` is `launchEnv`, `WHEELCHAIR_PROGRESS` and the Windows ones. `launchEnv`'s copy of `PATH` is left out of `session`. `tools.js:741-747` hands both parts to `shell.js`. The login shell gets `service` only.
- **Order:** service environment, then login environment, then the session's own variables and any Windows ones. `PATH` is the login one plus service entries it lacks, in that order.
- **Slow or failing:** after 10 seconds, a non-zero exit or bad output, kill its process group, use today's environment, and put one line in the first command's result: "Your login files did not load, so tools they set up may be missing." It is not retried for that agent.
- **Secrets:** the session token and other session variables are not given to the login shell. Output redaction is unchanged. Nothing is saved or logged.

**Test:** `machine/test/native-runner.test.js` with a temporary home: a `.bashrc` that sets `PATH` past the interactive check, a file that prints, one that fails, one that hangs (short injected limit), and one that sets the session token variable.

### 8. Problem report (W15)

- **Machine:** `runner.js` exports its fixed fault reasons (`runner.js:229-233`). `owners.js` gives a stopped session `native_end: {reason, code, signal}` from its journal's `fault`, `stopped` or `exit_unconfirmed` rows, and the machine's session list carries it.
- **Refused before it ran.** Each refusal carries a fixed `code`: `native_program` (exists), `native_settings` ("could not use these settings", `lead.js:571`), `native_model` and `native_exit` ("could not confirm the selected model" and "stopped while starting", `owners.js:83,85`). The machine forwards only listed codes (`service.js:9287`); the three new ones join that list.
- **Saved on every path.** One function in `sessions.js`, `recordStartFailure(session, error)`, saves `start_failure: {code, status}`. The ordinary start, live restart (`failUnlaunchedReplacement`), gated restart and handover (`succession.js` `launch`) all call it. The report prints `start refused` with the code, or `unknown`, and the HTTP status (400-599). No message text.
- **Cards:** `start-problems.js` saves `cause` on each card line, beside `provider`.
- **Hub:** `threadDetails` prints `stopped because`, `exit code` and `signal`, joined by session name, and for waiting starts and start-problem cards each `provider` and `cause`. Every value passes the existing `word()` allowlist, or is an integer 0-255; anything else prints `unknown`.
- Never included: card text, `owner.json`, provider output, paths, keys.

**Test:** `viewer/test/problem-report.test.js` with a planted key, path and unknown reason; each refusal code. On the real-machine fixture: a start refused for its settings, and the same refusal through live restart, gated restart and handover, each show their code in the report; and an agent that stopped by a fault shows its reason, read through the machine's own session list.

### 9. Mac checks (W14)

Add one step after "Install services", which has already installed the viewer's packages: `node --test --test-name-pattern "a standalone native build commits, merges, verifies and reports through its sessions$" viewer/test/app-planning-remote-single.test.js`, with `TMPDIR=/private/tmp` and `timeout-minutes: 5`. It uses a real hub, machine service, git and runner with scripted AIs, from lead to merge.

- **Cost:** 4.9 s on hearth; not measured on Mac. The job uses about 10 of 30 minutes, so the 5-minute cap fits.
- **Fails the job:** a failed or timed-out test, or **zero matching tests**. Node passes when a pattern matches nothing, so the step checks the test's `ok` line.
- T1 changes this fixture to use the installed default, so the step proves the default on Mac.

### 10. Docs and tests

- **Fixture (W8):** `machine/test/helpers/service-fixture.js` writes `agent_transport: "terminal"` unless a test passes native options or asks for the default. Terminal tests then use the shipped switch. Do the same in `viewer/test/helpers/real-machine.js` and any test building `MachineService` itself.
- **Docs (W9):** every file in W9. `viewer/app/API.md` drops the retired hub setting. `machine/API.md` gets the route, the status fields and the retired block. Drop "pilot" and flag instructions. Role rules change only in `lead.md:469-479` and `sub-lead.md:132-139`: Pi has no scout. Recheck `Source:` lines and the guide index. Add `personal-tools.js` to `machine/AGENTS.md`.

### Non-goals

Removing sign-in terminals; a real Mac; falling back to a terminal after a failed start; a per-project or per-thread switch; Auto mode (D5); Claude account (D9) or plugin servers; dev servers that outlive a turn.

### Owners

- Is a project on, terminal or not: `selection.js`
- Switch value: that machine's `machine.json`, through `service.js`
- Protocol a restart must require: `start-problems.js`
- Which built-in tools a role may use: `selection.js` (`ownAccess`)
- Own tools, helper names, launch arguments: `connectors/<cli>/native.js`
- Personal servers: `machine/lib/personal-tools.js`; login environment: `shell.js`
- Why an agent stopped: `runner.js`, `owners.js`

### Trials before merge

**Safe setup for both:** new empty folders for state and `TMUX_TMPDIR`; `TMUX` and `TMUX_PANE` unset; `tmux ls` shows no sessions; scratch ports; a throwaway skill and local stdio server; accounts already signed in; no sign-in, sign-out or account switch; never the live hub, `machine.json` or sessions.

| # | Must show |
|---|---|
| P5 | the WSL build in section 2 |
| P6 | real accounts on hearth, scratch service: default start, switch off, restart, switch on, restart; then a helper, a skill and a personal server through Wheelchair in each AI, and an interrupted Codex lead whose helper stops |

An AI that fails one extra in P6 ships without that extra only if Collin agrees (D3).

### Work split

| # | Work | Owns | After |
|---|---|---|---|
| T1 | Sections 1, 3, 4, 5, machine half; `ownAccess` (6); the code list and `native_end` in the session list (8) | `selection.js`, `documents.js`, `service.js`, `native-inventory.js`, both test helpers, `app-planning-remote-single.test.js`, their machine tests | – |
| T2 | Sections 1, 3, 4, 5, hub half and Settings; saving `start_failure` and `cause` (8) | `start-problems.js`, `live-restart.js`, `succession.js`, `sessions.js`, `harnesses.js`, `routes.js`, `balancer.js`, `machine-client.js`, `viewer/pages/settings.js`, their tests | – |
| T3 | Section 6 | `connectors/`, `personal-tools.js`, `lead.js`, `tools.js`, `viewer/app/settings.js`, their tests | T1, T4, T5 |
| T4 | Section 7; the `native_settings` code (8); the fleet test (1), after T1 | `shell.js`, `lead.js`, `tools.js`, shell tests in `native-runner.test.js` | – |
| T5 | Section 8 | `runner.js`, `owners.js`, `problem-report.js`, its test | T1, T2, T4 |
| T6 | Sections 2 and 9 | `ci.yml`, `test-support/` | T1 |
| T7 | Section 10 docs | `docs/guide/`, `protocol/`, `machine/API.md`, routers | T1-T6 |

T1, T2 and T4 run in parallel, then T5, then T3. T5's report tests need the codes and saved failures from the first three. T3 also edits `lead.js` and `tools.js` (after T4), `runner.js:89` (after T5) and `native-providers.test.js` (after T1).

### Validation (targeted)

- **1, 3, 4, 5, 6 machine:** `node --test machine/test/native-providers.test.js machine/test/personal-tools.test.js machine/test/service.test.js machine/test/service-live-restart.test.js`
- **3, 4, 5, 8 hub:** `npm --prefix viewer test -- test/app-planning-remote-single.test.js test/app-native-pilot.test.js test/app-native-special.test.js test/app-harnesses.test.js test/problem-report.test.js`, plus the restart, handover and Settings tests `pick-tests.js` lists
- **7:** `node --test machine/test/native-runner.test.js`
- **9:** the step's command locally, then the Mac job

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| The switch changes while a restart is between stop and launch: the start is refused | Pressing Restart lead again works | planning |
| A project registered again under another spelling of its path mid-thread is refused as changed | Two unusual things together, and a new thread works | planning |
| A hub update lands between saving a gated restart and stopping the lead, on a machine left on another version: the lead stops and its replacement waits for that machine's update | Seconds-wide window plus a version mismatch; updating the machine finishes it | review-round-3 |
| A machine on another version fails its status check, then answers the start a moment later: it starts the agent by its own older rules | Two unlikely things together, and true today | review-round-3 |
| A later Antigravity version answers the automatic `/compact`: the command and its reply show in the chat (`connectors/agy/hub.js:58` hides it only when there is no reply) | Neither live trial got a reply, and terminal agents rely on the same rule. Cosmetic: no message is lost or sent twice, so no private marker is needed | T13 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | A long thread on Kimi and on Antigravity passes its context limit: the AI compacts itself and the thread carries on | planning |
| 2 | Kimi or Antigravity asks permission for its helper: the request is approved by exact name, and any other is refused | planning |
| 3 | A project lead's researcher on Codex can still search the web, as in a terminal | planning |
| 4 | A Claude personal server saved with a sign-in connects when Wheelchair passes it, or shows as failed without stopping the agent | planning |
| 5 | The login environment is read with zsh on the Mac checks | planning |

## Review Rounds

### Round 1 — 2026-12-28
**Input:** 9bff528f5493fe078a1fde63b8b9d4eda6f740b0
**Outcome:** unclean
**Changed since:** nothing, first review of the whole Spec
**Lanes:** intent (GPT), mechanics (Gemini); cross-family: yes

| # | Finding | Severity | Verdict |
|---|---------|----------|---------|
| 1 | The hub's own per-machine setting overrides the switch | blocking | upheld; checked, and set on hearth. Section 1, D18 |
| 2 | The hub's version check already stops mixed-version starts | major | upheld; section 5 rewritten around it |
| 3 | A handover from a terminal lead loses its existing plan (both lanes) | major | upheld; section 4 |
| 4 | A start refused before it ran has no reason in the report | major | upheld; section 8 |
| 5 | The WSL trial's fixture sets the hub setting itself | minor | upheld; section 2 |
| 6 | The hub would still require native for a terminal lead's helpers | blocking | upheld; section 3 |
| 7 | The shell cannot tell service from session variables | blocking | upheld; section 7, T4 |
| 8 | Nothing produces `helper` access | blocking | upheld; `ownAccess` in section 6 |
| 9 | Personal servers would skip mappers, designers, reviewers and Kimi | major | upheld; section 6 |
| 10 | `balancer.js` has no owner | major | upheld; T2 |
| 11 | A group handover skips the workspace check | major | upheld; section 4 |
| 12 | Start-problem cards do not save their cause | major | upheld; section 8, T2 |
| 13 | No test joins the machine's stop reason to the report | major | upheld; section 8 |
| 14 | Switch route must clear cached status; `harnesses.js` reads the old map | minor | upheld; section 3 |

### Round 2 — 2026-12-28
**Input:** 6a4018fa8e5cb07a4dceab218e991cdfa23b1e3d
**Outcome:** unclean
**Changed since Round 1** (`git diff 9bff528f5..6a4018fa8`): the hub's own setting retired (1, D18); WSL fixture (2); what the hub requires per start, fresh status (3); group handover check and plan adoption in a handover (4); mixed versions rewritten (5); `ownAccess`, who gets personal servers (6); shell variables kept in two parts (7); refused starts and card causes (8); owners, work split and order
**Lanes:** intent (Claude), mechanics (GPT); cross-family: yes

| # | Finding | Severity | Verdict |
|---|---------|----------|---------|
| 1 | A terminal lead moving over would be refused by a check meant for leads without terminals (both lanes) | blocking | upheld; section 3 says when it runs and when the start is pinned |
| 2 | Refusal codes are dropped or missing on the way to the report (both lanes) | major | upheld; section 8 |
| 3 | Restarts and handovers do not save why they failed (both lanes) | major | upheld; section 8 |
| 4 | A gated restart can stop a terminal lead before checking the machine's version | major | upheld; section 3 |
| 5 | Without the pin, a group restart could create a missing checkout | major | upheld; section 4 |
| 6 | The fleet inventory still reads the retired hub setting | minor | upheld; section 1 |
| 7 | Rules kept for older machines can never be reached | minor | upheld; removed from sections 3 and 5 |
| 8 | `tools.js` also reads the shell variables | minor | upheld; section 7, T4 |
| 9 | The stop-reason test could skip the real session list | minor | upheld; section 8 |
| 10 | No test for a switch change with cached status | minor | upheld; section 3 |
| 11 | No test that a real researcher start gets web access | minor | upheld; section 6 |

### Round 3 — 2026-12-28
**Input:** 1b24156005bcd0efffb899dab34e065e433d603f
**Outcome:** clean
**Changed since Round 2** (`git diff 6a4018fa8..1b2415600`): when a restart is pinned and checked, version check before a stop, dropped "latest lead" pin (3); group checkout check (4); older-machine rules removed (5); researcher test (6); `tools.js` reader (7); refusal codes, where failures are saved, real-path report tests (8); fleet inventory (1); work order
**Lanes:** intent (Claude), mechanics (GPT); cross-family: yes

| # | Finding | Severity | Verdict |
|---|---------|----------|---------|
| 1 | Placement can still pin a terminal lead's restart, against section 3's wording (both lanes; mechanics said major) | minor | downgraded: section 4 accepts that move pinned or not, so nothing fails. Wording fixed |
| 2 | A hub update between saving a gated restart and the stop skips the version check | major | accepted-risk, rare path |
| 3 | A failed status check followed by a working start can reach a machine on another version | major | accepted-risk, rare path; same as today |
| 4 | Fleet clearance must follow the switch | minor | upheld; section 1 |
| 5 | Refusal tests must cover all three restart paths | minor | upheld; section 8 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: the machine decides: default on, the switch, one rule per start, status, inventory, `ownAccess`, refusal codes, test fixtures (sections 1, 3, 5) | `machine/lib/native/{selection,documents}.js`, `machine/service.js`, `machine/native-inventory.js`, both test helpers, `app-planning-remote-single.test.js`, machine tests | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-66 | native-providers, service, native-runner, `machine/test/run.sh` | done |
| T2 | The hub follows each machine's switch; Settings; `cause` on card lines (sections 1, 3, 5, 8) | `viewer/app/{start-problems,harnesses,routes,balancer,machine-client,ready,succession-policy}.js`, `viewer/pages/settings.js`, their tests | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-67 | app-harnesses, Settings spec, picker | done |
| T4 | Commands see the login environment; `native_settings` code; zsh test (sections 7, 8; Check Once Built 5) | `machine/lib/native/{shell,lead,tools}.js` (named parts), shell tests in `native-runner.test.js` | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-68 | native-runner, native-providers | done |
| T10 | Viewer tests that turned agents without terminals on after startup use the default or startup options | `viewer/test/` (tests only); after T1 and T2, before T2b and T3a | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-71 | each changed file, whole viewer Node suite | done |
| T1b | tricky: running group, assistant and project leads move over; plans adopted (section 4, machine half) | as T1, after it | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-69 | native-providers, service-live-restart, real-machine tests | done |
| T2b | tricky: restart and handover follow the switch; version check first; `resume_plan`; `start_failure` on every path (sections 3, 4, 8) | `viewer/app/{live-restart,succession,sessions,start-problems}.js`, their tests; after T1, T2 | heavy / gpt-6.2-sol (step up after two failed tries at standard xhigh) | wc-c2933bae8877-worker-75 | restart, handover and real-machine tests | done |
| T5 | The problem report says why an agent did not start or why it stopped (section 8) | `machine/lib/native/{runner,owners}.js`, `viewer/app/problem-report.js`, the session list line in `service.js`, their tests; after T1b, T2b, T4 | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-76 | problem-report, native-runner, real-machine tests | done |
| T3a | Helpers, skills, web access and their instructions per AI (section 6) | `connectors/`, `machine/lib/native/{lead,tools,runner}.js`, `viewer/app/settings.js`, their tests; after T5 | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-77 | native-providers, app-native-special | done |
| T3b | Personal tool servers (section 6) | `machine/lib/personal-tools.js`, `connectors/`, `lead.js`, their tests; after T3a | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-78 | personal-tools, native-providers | done |
| T6 | Mac build step; smoke scripts test the default (sections 1, 2, 9) | `.github/workflows/ci.yml`, `test-support/`; after T1 | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-70 | the step's command, test-support tests | done |
| T7 | Docs, routers and the guide (section 10) | `docs/guide/`, `protocol/`, `machine/{API,AGENTS}.md`, `viewer/app/API.md`; after all code | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-79 | picker, `Source:` check | done |
| T8 | P5: the WSL build | report only; final code commit | standard / gpt-6.1-terra | wc-c2933bae8877-worker-86 | section 2 | done |
| T9 | P6: real accounts on hearth, and Check Once Built 1-4 | report only; final code commit | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-81 | Trials before merge | done |
| T11 | The saved compaction limit reaches Claude and Codex agents without a terminal (section 6, D23) | `connectors/{claude,codex}/native.js`, one config line in `lead.js`, `native-providers.test.js`, `session-compaction.test.js` | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-82 | native-providers, session-compaction, native-runner; both real CLIs accept it | done |
| T12 | Evidence only: can an Antigravity agent without a terminal be compacted, and what would building it take (D23) | report only | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-83 | pasted trial output | done |
| T13 | tricky: Antigravity compacts at the end of a turn that passes the saved limit (section 6, D23) | `connectors/native-acp.js`, `connectors/agy/`, one line in `viewer/app/sessions.js`, `native-providers.test.js`, `native-runner.test.js`, `app-compaction.test.js`, `app-native-pilot.test.js` | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-84 | those suites; one live trial | done |

## Log

- 2026-12-28 — At Collin's choice (card 5d2a5ea5) the lead removed Linear and all Claude skills from hearth, on both Claude accounts, and turned off Claude's skill and plugin syncing there (`syncClaudeAiSkills`, `syncClaudeAiPlugins`). No repository change. W19's inventory no longer applies.
- 2026-12-28 — Ready check: hub and machine service answer, both at main 4384026ba; Codex sign-in passes with 89 hours left; Claude 2.1.358, Codex 0.180.0, Kimi 2.11.0, Antigravity 1.6.4 and Pi 1.10.0 installed.
- 2026-12-28 — Build started by sub-lead-14. T1, T2 and T3 of the work split are each two tasks, because earlier rounds' large briefs came back partial. T1 also takes the fleet inventory test from T4: its code changes that test, so the suite would otherwise be red in between.
- 2026-12-28 — Check Once Built owners: rows 1, 2, 3 and 4 go to T9 (real accounts); row 2 also gets a scripted test in T3a; row 5 goes to T4's zsh test, whose result comes from the lead's Mac checks.
- 2026-12-28 — Choice (sub-lead): workers start at effort xhigh, because Standard at medium and high stopped early in rounds 2 and 3.
- 2026-12-28 — T10 added at the lead's request: viewer tests such as `app-native-pilot`, `app-native-special` and `app-native-history` change native options after the service starts, which no longer narrows anything. Failures in those files on the merged branch are expected until it lands. T2b waits for it, because it edits the same tests.
- 2026-12-28 — T6 also moves late changes to native options in the smoke scripts to startup (found by T1).
- 2026-12-28 — T4 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable): worker-68, `66bb0067b`. Re-run after the merge: 252 pass, 1 skipped (zsh, not installed here) in its three test files.
- 2026-12-28 — Fixed at integration: the login read ended only when its output pipe closed, so a startup file that leaves a program running would have timed out. It now ends with the shell.
- 2026-12-28 — Choice: T4, `shell.js`: login output over 4 MiB counts as bad output.
- 2026-12-28 — Choice: T4, `shell.js`: a failed or cancelled read is killed at once, with no grace period.
- 2026-12-28 — Choice: T4, `shell.js`: stopping one waiting command stops the shared read for all of them; a later turn reads again.
- 2026-12-28 — Choice: T4, `shell.js`: a session token found in the service's own environment is also kept from the login shell.
- 2026-12-28 — Choice: T4, `shell.js`: the notice appears in the command's first answer only, not in later waits.
- 2026-12-28 — Choice: T4, `shell.js`: the limit of four running commands is checked again after the read.
- 2026-12-28 — Choice: T4, tests: a fake shell gives the bad output; zsh is looked for in standard folders and `PATH`; extra cases for cancelling, large output and Windows `PATH`.
- 2026-12-28 — T1 accepted (band: self, tricky): worker-66, `f89ca5cdb`. Its machine suite was re-run on its own checkout: 2,647 pass, 0 fail, 2 skipped. It sent three results (the last two change only its report), so the merge tool refused and the same tip was merged by branch name. For the same reason its comparison record could not be published; it has no screens.
- 2026-12-28 — T2 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable): worker-67, `0c9985f73`.
- 2026-12-28 — T1's 50 viewer failures, traced on T1 and T2 merged. `app-planning-remote-single`: failed because its fixture changed options after startup; fixed at integration, now 36 of 36, including the standalone build on the installed default. `app-native-pilot` 6, `app-native-special` 2, `app-native-history` 6, `app-base-switch` 2: every lead started in a terminal, because the file sets options after startup or writes the retired block (lines listed in T10's work). `app-round-start` 3: same symptom, not yet re-run on the merge. T10 proves all of these by fixing them. None is left over for T1.
- 2026-12-28 — Choice: T1, `selection.js`: startup options that do not require native keep today's "native if it fits, else a terminal", as a third answer `auto`.
- 2026-12-28 — Choice: T1, `selection.js`: the status row for every project is worked out with a made-up absolute path.
- 2026-12-28 — Choice: T1, `service.js`: saves of the switch run one at a time; a lead start still in progress also blocks a terminal lead.
- 2026-12-28 — Choice: T1, tests: a scripted real runner for the no-block start, a stand-in launch for the table of starts.
- 2026-12-28 — Choice: T2, `routes.js`: `POST /machines/<name>/agent-transport` returns the machine's own status and body; no answer is "isn't reachable".
- 2026-12-28 — Choice: T2, `settings.js`: the page reads the machine again after every save, failed or not.
- 2026-12-28 — Choice: T2, `start-problems.js`: the added line sits in the first old program's detail text, and any update state joins its main text.
- 2026-12-28 — Choice: T2, `balancer.js`: which AIs can review is judged as if the current live lead started the verifier.
- 2026-12-28 — Choice: T2, tests: the machine stand-in offers the switch route only when a test asks; one desktop width for Settings.
- 2026-12-28 — T2 follow-up merged (`ca497285f`, band: self read): at the lead's direction the terminal-switch advice sits at the end of the last old-program line, so an update's state is no longer hidden. `start-problems` and `app-harnesses` 91/91 after the merge.
- 2026-12-28 — `service.test.js` expects the forwarded `native_settings` code (`e9972431b`, my fix on the lead's word; reported by worker-69). File 193/193.
- 2026-12-28 — T6 accepted (band: scout, self read): `e44a09adc`. Rerun by me: the Mac step's command passes and prints its `ok` line; `test-support` 130/130. Real-account runs are T8 and T9; the Mac jobs are the lead's.
- 2026-12-28 — Choice: T6, native-build-live.js: the login check uses a temporary home's startup files, never the person's own.
- 2026-12-28 — Choice: T6, native-cli-profile.js: `WHEELCHAIR_SMOKE_CLAUDE_ACCOUNT` names another signed-in account folder; default `personal`.
- 2026-12-28 — Choice: T6, native-build-live.js: "no process left" reads a unique marker from Linux `/proc` plus the runner PIDs in the journals, so it runs on Linux and WSL only.
- 2026-12-28 — Choice: T6, native-upgrade.js: one request keeps its explicit protocol pin, to prove an old service refuses it.
- 2026-12-28 — Choice: T6, native-thread-live.js and native-provider-thread-live.js: `nativeRequired` is set at startup so they cannot fall to a terminal unnoticed.
- 2026-12-28 — Choice: T6, verifier-pane-cleanup.test.js: selects the terminal switch and a private tmux folder, since it tests a pane.
- 2026-12-28 — Choice: T6, ci.yml: the output is kept with `tee` and `pipefail`, then checked for the exact `ok` line.
- 2026-12-28 — Decision (lead, during build): grouped project leads run without a terminal, like single-repository ones. Their missing Read, Glob and Grep is settled by native-by-default D10 (Wheelchair tools only; a researcher reads files), so section 4's terminal fallback is not used for them. T1b must leave no such fallback in `transport()` and prove start, the move from a terminal lead, one tool that resolves the group's project, and its researcher. T3 is unchanged: only the researcher gets `helper` access.
- 2026-12-28 — T10 accepted (band: scout, self read): `0ee126594`. No case lost and no product code changed; its final viewer Node run: 5,178 pass, 0 fail.
- 2026-12-28 — Choice: T10, app-native-pilot.test.js: the "native lead, terminal helpers" case became "optional native lead, native helpers", since section 3 ends mixed families; its old branches stay in the test but no longer run.
- 2026-12-28 — Choice: T10, app-native-pilot and app-native-history: cases that wrote the retired block now use the installed default.
- 2026-12-28 — Choice: T10, app-native-special, app-native-history, app-base-switch, app-round-start: narrow profiles kept, given at startup.
- 2026-12-28 — Choice: T10, app-planning-remote-multi, app-codex-missed-turn-end, helpers/hub-machine.js: their machines are switched to terminals, because their stand-in programs only work in `tmux`.
- 2026-12-28 — T1b's first result (`7200f8ed4`) sent back: it still had the terminal fallback for grouped project leads, and it hid a "plan assignment changed" refusal for a lead whose saved plan belongs to another checkout. Same worker, same attempt: it had already begun the rework.
- 2026-12-28 — After T10's merge I reran, on the thread branch, the files behind the 39 and 11 viewer failures: app-planning-remote-single 36/36, app-native-pilot 39/39, app-native-special 6/6, app-native-history 6/6, app-base-switch 34/34, app-round-start 83/83; also app-planning-remote-multi 3/3. All came from late or retired settings in the tests; none was left over for T1.
- 2026-12-28 — T1b also makes the stand-in `tmux` in `real-machine.js` keep its sessions (lead, from worker-72): it always listed none, so with section 4's rule a new terminal lead looked stopped. T2b's real-machine tests of restart, gated restart and handover, in both directions, need it; hub-side request tests alone do not cover section 3. After the merge I rerun T6's checks, since the WSL build uses the same fixture.
- 2026-12-28 — T2b's first attempt (worker-72, `39304923e`) came back blocked and partial, and said so. The hub code for all six items is written; real-machine handover, the group cases, the plan with its mapper, and the final test runs are missing. The handover test failed on its own setup (no `active_lead`, second account signed out). Next: merge T1b, then this branch, then a fresh attempt on the combined code, because several cases need T1b's half and the shared `tmux` stand-in.
- 2026-12-28 — T1b's product code merged at `5ca7d5be5` (band: self, tricky); the stand-in `tmux` follows from the same worker before the row closes. No terminal fallback is left in `transport()`. The grouped project lead test covers a fresh start, the move from a terminal lead, a refresh across both repositories through the real hub, and its researcher. On the thread branch: the five machine files 568 pass, 0 fail, 1 skipped (zsh); app-planning-remote-single 36/36, app-native-pilot 39/39, app-native-special 6/6. worker-69 sent several results while rework messages crossed, so it is merged by branch.
- 2026-12-28 — Choice: T1b, selection.js: a pinned optional start keeps the workspace checks, since the pin makes it one without a terminal.
- 2026-12-28 — Choice: T1b, selection.js: a machine without a `tmux` probe counts as "not answered", so nothing is treated as stopped.
- 2026-12-28 — Choice: T1b, selection.js: guarded and planning starts stay excluded now that special leads are checked before groups.
- 2026-12-28 — Choice: T1b, documents.js: adoption needs a committed IDEA.md, and checks the slug when there is a PLAN.md; the log line names the session, no paths or plan text.
- 2026-12-28 — Choice: T1b, multi-repo-workspace.test.js: the group cases use a real hub, real Git workspaces and the agent's own tool dispatcher; the runner and `tmux` are doubles.
- 2026-12-28 — T2b's partial branch (`39304923e`) merged as the base for its second attempt.
- 2026-12-28 — T2b, second attempt (worker-73): rewritten brief, same tier and effort. The first try stopped on test setup, not on the code. It starts from both halves plus the shared `tmux` stand-in (`04cc88b2a`, merged; app-native-pilot 41/41 on it).
- 2026-12-28 — T1b accepted (band: self, tricky): `7f3bd801f`. On the thread branch: multi-repo-workspace 88/88; every viewer file that uses the real-machine fixture, plus app-new-thread, 480 pass, 0 fail (the failures in its report predate T10); T6's checks rerun on the changed fixture: `test-support` 130/130 and the Mac step's test passes. The comparison service refused its checkpoint because the attempt sent more than one result; it has no screenshots.
- 2026-12-28 — Choice: T1b, real-machine.js: the stand-in `tmux` keeps one folder per session in the fixture's own root and answers "no server" when there are none.
- 2026-12-28 — T5 starts beside T2b's second attempt: the saved start failures it needs are already merged, and the two own different files.
- 2026-12-28 — T2b: worker-73's handover from no terminal to a terminal was refused with "A native session in this thread may still be running". The lead read it as a request sent without the thread's checkout, since that refusal only runs then; no machine change unless a request that carries a worktree is refused too. If the hub drops the checkout, my review of T2b must check group threads for the same.
- 2026-12-28 — T2b's second attempt (worker-73, `8fc28932b`) stopped partial again. Merged and sound: a refusal just before a gated stop ends the restart with its reason and leaves the lead running; gated restart proven both ways to the end; one `tmux` stand-in. The two app-live-restart failures were stale tests: one counted status calls, one stand-in never reported `agent_transport`. Fixed by me (`0d674a960`), file 139/139. The refused handover carried no worktree, most likely because the test went on with the thread object from before its lead started; the hub itself copies the worktree.
- 2026-12-28 — T2b, third attempt (worker-75): only the missing real-machine proofs, brief rewritten with the diagnosis. Escalated from standard to heavy: two tries failed with effort already at its limit.
- 2026-12-28 — T5's first attempt (worker-74, `8fa2f8407`) stopped partial: its product code is sound and merged; the gated part of its test forced the refusal with an empty model, which a gated restart replaces. Second attempt (worker-76), same tier, rewritten brief: force the refusal in the machine's own adapter step. T2b's test covers the handover refusal; I add the report check there when both are merged.
- 2026-12-28 — Choice: T5, owners.js: a stopped agent's reason comes from its last fault, its code and signal from the final journal row; a missing field is null and prints `unknown`.
- 2026-12-28 — Choice: T5, problem-report.js: stop reasons are read from the machine's live session list when the report is made, not saved on the thread; if the machine does not answer, the lines are left out.
- 2026-12-28 — Decision (lead): the switch counts as on unless a machine's status says `terminal`. `replacementProtocol` now keeps the restart checks for a missing field or an unread status; my earlier change to the app-live-restart test is undone. The other app-live-restart failure was a test counting status calls, which T2b's re-check before the stop shifts by one.
- 2026-12-28 — T5 accepted (band: scout, self read): `0d000bed5`. Real machine: a settings refusal through the ordinary start, live restart and gated restart, a real fault, an ordinary exit and a user stop all show in the report. The handover refusal joins T2b's test at its merge.
- 2026-12-28 — Choice: T5, problem-report.js: signals are checked against Node's own list; `launch not admitted` counts as a fixed reason; a gated restart's waiting problems are listed too.
- 2026-12-28 — Choice: T5, problem-report.test.js: the silent-machine test uses a 100 ms report limit, 500 ms of scheduling allowance and a 1.2 s watchdog.
- 2026-12-28 — Choice: T5, native-runner.test.js: the startup refusal test reuses the scripted Codex without its sandbox check, in a temporary Git project.
- 2026-12-28 — T2b accepted (band: self, tricky): `b13eaa8d1`, third attempt, at heavy; the first two came back partial on test setup. Real-machine cases pass: handover both ways, handover with a plan and its mapper, grouped handover, gated restart both ways. The refused handover seen earlier was test setup; the hub was unchanged. The problem report check covers all four launch paths (`d98cfec36`).
- 2026-12-28 — Choice: T2b, tests: a loopback callback server connects the machine's events to the in-process hub; a scripted Codex stand-in gives a stable idle boundary and separate completion ids.
- 2026-12-28 — Choice: T2b, tests: `switchLead` uses ordinary thread creation with fixture Codex placement and a pinned mapper; `fixturePlan` commits only IDEA.md; the grouped project lead has its own case.
- 2026-12-28 — Choice: T2b, tests: the queue case drops a submit reply and hides its receipt; the refusal matrix removes the model at the machine's start boundary and checks clearing only on the ordinary start's same reservation.
- 2026-12-28 — Open: `app-native-special.test.js` failed once at `d98cfec36` ("codex native assistant and project lead use separate authenticated tools and accept direct corrections"); the error text was not captured. It then passed 74 runs of that test and 27 of the whole file, up to 14 in parallel. Unexplained; watch it in later runs.
- 2026-12-28 — Fix after T2b (`c41597761`, found by worker-77): recovering an ended terminal lead no longer runs the version check that guards a stop; T2b had widened it to every lead. New test fails on the old code. The project lead recovery test's stand-in status gained the two fields every machine sends.
- 2026-12-28 — Picker's list since T1b, run at `c41597761` with the whole viewer Node suite: viewer Node 126/126 files, app-send-now browser file, machine 82/82 files, secret-helper, all pass. On the first machine run `screen` and `service-live-restart` each had one failure whose text the runner cut; both passed alone and on the rerun. Looping them under load gave one failure in 24 file runs: `EADDRINUSE`, because the fixture's `port()` helper, unchanged from main, frees a port before the service takes it. That is the likely cause of the live-restart failure; the `screen` one was not reproduced. The viewer's real-machine fixture picks its port the same way, which may explain the earlier app-native-special failure; not proven.
- 2026-12-28 — P5 limits (Collin, through the lead): a training run on the WSL machine must not be slowed or stopped. P5 runs the build script once, after verification has passed, with no GPU, lowest priority, a 3 GB memory cap and at least 5 GB free at the start. A repeat needs the lead's agreement first. So the order is verification, full run, then P5; its report changes only this plan's folder.
- 2026-12-28 — T3a accepted (band: bigger-scout, self read: no scout available): `b3cbfe992`, plus my follow-up. On the thread branch: native-providers 80/80, native-runner 174 pass and the zsh skip, name-guard 2/2, multi-repo-workspace 88/88, app-native-special 7/7, app-native-pilot 53/53, char-hub-dispatch 17/17, app-planning-remote-single 36/36, app-project-lead-parity 49/49, app-settings 45/45.
- 2026-12-28 — Follow-up by me: removed T3a's fallback from `ownAccess` to `commandAccess` (every launch saves `ownAccess`; only tests lacked it). The stand-in Claude now requires the exact list per agent: five read and web tools for a project lead's researcher, all nine for a lead with command access, none for the assistant and project lead.
- 2026-12-28 — Choice: T3a, `connectors/*/native.js`: helper names and Claude's program-only environment are connector metadata (`scoutHelper`, `programEnv`), so no AI name is checked outside its connector.
- 2026-12-28 — Choice: T3a, `connectors/codex/native.js`: a helper turn is forgotten once its interrupt is sent, so a refused or unanswered reply cannot affect the lead.
- 2026-12-28 — Choice: T3a, tests: one test covers Pi's reviewer and assistant; the researcher test reuses the scripted Claude and registers its project through an ordinary thread; the shell environment test runs a real command with the launch's own shell settings.
- 2026-12-28 — Decision (lead, for T3b): by their own ACP replies, Kimi 2.11.0 takes stdio, HTTP and SSE servers and Antigravity 1.6.4 takes stdio and HTTP, so Antigravity's SSE entries are skipped and named. Only stdio is proven by a real call. P6 adds one real HTTP call in each and one SSE call in Kimi, plus Antigravity's skipped SSE entry.
- 2026-12-28 — Decision (lead, for T3b): the exact `--tools` lists in the test fixtures stay strict, and those fixtures run with an isolated, empty personal config.
- 2026-12-28 — Fix (`54250b986`, found by worker-78): T1b's group researcher test used the real Codex sign-in check, so it failed on a signed-out computer. Every Node test file this branch changed was then run with an empty home folder. `app-codex-missed-turn-end` fails there the same way on main, so it is not this change. `problem-report` failed now and then and led to the next fix.
- 2026-12-28 — Fix (T2b's code): a gated restart checked the machine again while its lead was still closing, was refused, and cancelled itself, leaving the lead stopped with no replacement. It now saves that the stop was sent, as live restart does, and checks only before that. New test fails on the old code. The real-machine report test failed 3 of 8 runs with an empty home before, 0 of 12 after.
- 2026-12-28 — worker-78's three viewer files that fail with an empty home (`app-codex-missed-turn-end`, `app-project-schedule-e2e`, `branch-name`) fail the same tests on main with an empty home, and all pass on this branch with the normal one. They need a signed-in Codex already on main, so they are not this change.
- 2026-12-28 — T3b accepted (band: bigger-scout, self read: no scout available): `4d4610af8`, its later test and report commits, and my follow-ups `911ac06f8` and `77b561b97`. On the thread branch: personal-tools, native-providers, name-guard, connectors-contract, project-mcp, native-runner, folder-tools-launch, comparison-launch and kimi all pass.
- 2026-12-28 — Fix by me (`911ac06f8`): personal servers get the same start environment as project servers (the service's, without sign-in variables); Wheelchair's own server names are reserved.
- 2026-12-28 — Fix by me (`77b561b97`): each AI's own file format is followed: an empty file means no servers, Antigravity's `serverUrl` is read, Claude's `streamable-http` is HTTP, and a server the person switched off stays off. Kimi and Antigravity sessions name and skip a server with a setting they cannot be given (`cwd`, `enabledTools`, `disabledTools`, `bearerTokenEnvVar`, `authProviderType`, `oauth`), because dropping a limit would widen it.
- 2026-12-28 — Test isolation checked: every personal-config lookup made by ten fixture suites (46 lookups) was inside a temp test folder, none in the real home.
- 2026-12-28 — Choice: T3b, `personal-tools.js`: in Claude's file the worktree's entry wins over the project path's; a missing file is silent, one that is not a regular file is reported as unreadable; Kimi's transport is inferred from `command` or `url`.
- 2026-12-28 — Choice: T3b, `personal-tools.js`: for Kimi and Antigravity, names outside letters, digits, underscore and hyphen are skipped and named.
- 2026-12-28 — Choice: T3b, `lead.js`: problems use the per-session problem lines, so mappers and reviewers show them too.
- 2026-12-28 — Choice: T3b, `connectors/*/native.js`: file locations and transports are connector metadata; the transport list is fixed, because entries are prepared before the AI says what it supports.
- 2026-12-28 — Choice: T3b, tests: the launch test switches off plan-document assignment and injects the unreadable-file error; broad suites ran with an empty home outside `/tmp`.
- 2026-12-28 — D19 built by me. Sign-in names confirmed in the installed programs: Pi reads `OPENROUTER_API_KEY` and `PI_*`; Kimi reads `KIMI_*` and `MOONSHOT_API_KEY`. `signInEnv` is used only by starts without a terminal, so terminal starts are unchanged. One test covers all five AIs plus a Pi reviewer, Codex without full access and both assistants; it fails when any of the four rules is broken. An older test that required Codex not to see service variables now requires the opposite and still requires the session token to be absent.
- 2026-12-28 — T9 attempt 1 (worker-80) came back blocked at row 1: the reply never showed. Cause: its trial script ran Pi on a separate profile but did not tell Wheelchair's transcript lookup about it, as `native-cli-profile.js` does. With that one line added I ran row 1 on `02b1ee2bb` and it passes: native start, switch off, the running lead answers, restart in a terminal, switch on, restart native. Attempt 2 starts at row 2 with a rewritten brief: no OAuth sign-in is copied, throwaway servers go in the fixture's own home, and every row is attempted.
- 2026-12-28 — After `02b1ee2bb`: machine 142/142 files and viewer Node 215/215 files pass (some from the test cache).
- 2026-12-28 — sub-lead-15 took over from sub-lead-14, whose account ran out of usage. Kept worker-79 (T7, finished) and worker-81 (T9, still working through queued messages).
- 2026-12-28 — T7 accepted (band: bigger-scout, self read: no scout available): `61a967b39`, merged by branch because it had sent more than one result. My follow-up makes the text corrections of D22 and moves the guide's `project-lead.md` line references by the one line 8195061e4 added.
- 2026-12-28 — Choice: T7, `agents-and-models.md`: the new material is four questions, linked to the existing project-tools answer.
- 2026-12-28 — Choice: T7, `machine/API.md`: old anchors kept where sections were renamed, so links from old proposals still work.
- 2026-12-28 — Choice: T7, `agents-and-models.md`: names `enabled = false` as the way to keep a server from all Codex agents.
- 2026-12-28 — Fix by sub-lead-14 (`25a2a53c1`): the real-machine fixture now stops its native agents when it closes, and fails if one does not stop. Before, one test left two scripted agents running on every run.
- 2026-12-28 — `25a2a53c1` checked: viewer Node after T7, 214 of 215 files pass, and no fixture process outlives the run. The one failure was the open `app-native-special` one, now explained.
- 2026-12-28 — Closed: the unexplained `app-native-special.test.js` failure. The test read a sent message's record as soon as the turn ended, but the hub may still be waiting for that message's receipt. Main has the same line. It now also waits for the queue to empty, as the test's other waits do. Under load it failed 7 of 48 runs before and 0 of 64 after.
- 2026-12-28 — T9, Kimi's "no account has room": reproduced without starting an agent. The trial script rewrote Kimi's launcher after its version check, so the machine reported "Checking Kimi Code's version", and the hub counted the account as signed out until its cached answer expired. Placement accepts Kimi seconds later. Not a product fault; the worker has the fix for its script.
- 2026-12-28 — T9 accepted (band: self, report only): merged by branch at `75ffbf624`, because it had sent more than one result. I read each trial's output, and stopped worker-81 with only queued wording requests left. P6 passes on every AI it names; Check Once Built 1 to 4 are in COMPLETION.md. No product code changed.
- 2026-12-28 — Compaction is proven live on Kimi and Antigravity, so no accepted risk is needed. The first tries proved nothing: the scratch files were not in the lead's worktree. The skill trials had the same fault and were all repeated.
- 2026-12-28 — Codex's personal server works from a config file. The earlier failure came from passing it with `-c`, which Codex drops once Wheelchair passes its own servers. Service variables reach it only if its entry lists them in `env_vars`; the guide now says so (text only, D22).
- 2026-12-28 — T9 row 3: the Codex helper stops with its lead in all three runs. A command it had already started may outlive the turn. That is Codex's own rule, reproduced without Wheelchair, and stopping the agent ends it. Not changed; the lead was told. See the note at the end of `reports/T9.md`.
- 2026-12-28 — Choice: T9, trials: synthetic words, Pi on `qwen/qwen3.5-9b`, Antigravity on `gemini-4-neon`, the scratch hub's reserve set to zero, and forwarding proxies that save only the events each row needs.
- 2026-12-28 — Decision (source: lead), D23: the saved compaction limit applies without a terminal too. Found through T9's Antigravity run, which reached 534k tokens. I confirmed it in the source: `lead.js` never carries the saved limit, and `viewer/app/sessions.js:4640` skips Antigravity when its transport is native.
- 2026-12-28 — Verification attempt 1 (round 9cf172d4, verifier-15, on `5189b9dbb`) stopped before it reported, because D23 changes the code. It gave no verdict. A fresh round opens once T11 and T12 are settled.
- 2026-12-28 — T11 accepted (band: scout, self read: no scout available): `2f3c3adea`. native-providers, session-compaction and native-runner pass again on the thread branch. My follow-up removes a viewer test helper the two machine test files did not need (my brief's wording caused it) and moves the guide's shifted line references.
- 2026-12-28 — Choice: T11, `native-providers.test.js`: the real-start check extends the existing personal-server test instead of adding a second fixture.
- 2026-12-28 — Choice: T11, `connectors/{claude,codex}/native.js`: each adapter also checks that the limit is an integer.
- 2026-12-28 — Choice: T11, trials: the Codex check used the profile's own model after a turn on `gpt-5.4` did not finish; the cause was not captured.
- 2026-12-28 — T12 accepted (band: self, report only): `e9f00c09b`. `/compact` as an ACP prompt works on Antigravity 1.6.4: context fell from about 89k to 19k tokens and the agent kept its memory. Sent bare, it returns no text, only a finished turn. `agy conversations compact` skips any conversation changed in the last ten minutes, so it cannot run between turns; whether it works after that was not tested, and does not matter here.
- 2026-12-28 — Choice: T12, trials: two 40 KB files and a synthetic word; the bare `/compact` was sent by a small direct ACP client, because Wheelchair adds its own trailer to a typed message.
- 2026-12-28 — Asked the lead: build Antigravity's limit in the adapter (compact at the end of the turn that passes it), or correct the Settings text.
- 2026-12-28 — Decision (source: lead), D23: build Antigravity's limit in the adapter, under the seven rules now in section 6. Verification and the full run follow at once, unless the live trial fails.
- 2026-12-28 — Decision (source: lead), T13: the proof that a compaction shrank the context is Antigravity's own usage before it and after the next real turn. The hub's `context_tokens` stays null for agents without a terminal, as on main: no page shows it, and its only use is the terminal compaction decision. Not a gap.
- 2026-12-28 — T13 accepted (band: self): `fe103911a`, merged as `758fd0f82`. Self read: tricky, and no scout available. The compaction took 9.188 seconds; the adapter gives up after 90. The sub-lead read the live transcript: the compaction added `USER_INPUT` and `CHECKPOINT` and no reply.
- 2026-12-28 — T13, checked: the trial's chat listed the queued question after its answer. The transcript and the chat reader have them in order, and the real-machine test shows them in order with and without a compaction. The trial read the chat every 25 ms, so the likely cause is the existing hold on a message's transcript copy until its delivery is confirmed (`viewer/app/chat-sent.js`). Not caused by T13.
- 2026-12-28 — Choice: T13, `connectors/registry.json`: regenerated with the exporter, as the lead allowed; only the note changes.
- 2026-12-28 — Choice: T13, `native-acp.js`: 90 seconds for the compaction, then one second for its cancelled reply.
- 2026-12-28 — Choice: T13, `native-acp.js`: a turn in which any tool was refused is not compacted, even if the agent carried on afterwards.
- 2026-12-28 — Choice: T13, tests: the cases that must not compact share one table; timers are mocked; a scripted ACP program exits on the compact prompt; fixture files release the held compaction.
- 2026-12-28 — Choice: T13, live trial: five random 40 KB files and a synthetic word; it stopped after the third file crossed the limit.
- 2026-12-28 — Verification attempt 1 is closed without a verdict. Its verifier was stopped when T11 to T13 were added, and its round stays tied to `5189b9dbb`. Wheelchair refuses a fresh round while the same sub-lead's earlier one is unresolved, and a replacement in the old round checks out the old commit. So a short replacement confirms that and reports BLOCKED; attempt 2 then checks the current commit in a fresh round.
- 2026-12-28 — Verification attempt 2: PASS at `a12ce44d5`, no gaps, no new rare paths. Full run on that commit: the second run passed in all nine suites. The first had five load failures; COMPLETION.md has the evidence.
- 2026-12-28 — T8, first attempt (worker-85): stopped before the build, so the one WSL run is unused. The sub-lead's brief asked for a command found through "that account's login files"; the Spec asks for one that needs the login environment, which the script checks with its own login file. The brief is corrected.
- 2026-12-28 — The sub-lead rehearsed the WSL command on hearth, in a separate clone and under the same limits. It failed: on the installed default the script never registered its plan through the lead, so the sub-lead's start was refused, correctly. Fixed in `test-support/smoke/native-build-live.js` by the sub-lead; no product code changed. A second rehearsal built, merged and returned the right proof, but the verifier had added `git rev-parse HEAD &&` to the test command, which the script checks literally; its prompts now say to add nothing. Three further rehearsals passed, each in about 33 seconds with a peak of 473 MB. The new commit is verified again before T8.
- 2026-12-28 — Verification attempt 3: PASS at `f75734a85`, no gaps, no new rare paths. The full run on that commit passed in all nine suites.
- 2026-12-28 — T8 accepted (band: self, no scout available; report only): the one WSL build passed on `f75734a85`, with all four roles native, inside the memory and CPU limits. The sub-lead checked the machine again afterwards, read-only: `machine.json`, the service, the tmux sessions and the Python processes match the record from before the run, and the scratch folder is gone.
- 2026-12-28 — Choice: T8, monitoring: a script outside the capped scope sampled `/proc`, memory and the fixture's saved sessions once a second, so a process shorter than that may not have been seen.
- 2026-12-28 — Choice: T8, before/after record: it lists every saved session key on that machine, including ended ones.
