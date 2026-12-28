---
slug: terminal-free-everywhere
status: planning
created: 2026-12-27
---

# Agents run without terminals everywhere

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves.

## Open Questions

Ordered by leverage; discussed one at a time.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | An agent without a terminal gets a shell only on an account in Bypass mode (`machine/lib/native/selection.js:16-24`). Bypass is the default | What agents on an Auto account should do after the switch: stay on terminals, or run without a shell | yes | |
| W2 | Shell commands run as `/bin/bash -c` with the machine service's environment, so a person's login setup (nvm, pyenv, direnv) may be missing (`machine/lib/native/shell.js:80-95`) | Load the login environment once, and how terminals get theirs today | yes | |
| W3 | Shell jobs have no input and end with the turn; dev servers do not outlive a turn | Whether anything beyond a clear instruction to the agent is needed | yes | |
| W4 | Turning the setting off strands threads: a native lead, its helpers and its restarts stay pinned native but can no longer launch (`selection.js:289-304`, `viewer/app/start-problems.js:19-34`) | A way back that lets the next lead restart use a terminal, without replaying uncertain messages | no | |
| W5 | A multi-repo terminal lead cannot restart into native: it lacks a recorded workspace owner (`selection.js:153-174,209-227`). Assistant and project lead restarts need a native source (`selection.js:256-269`) | Running threads of these kinds must also move over at restart | no | |
| W6 | After the switch, a running thread's terminal lead cannot start any helper until it is restarted ("Restart the lead first", `viewer/app/balancer.js:215`) | Whether such a thread keeps terminal helpers until its lead restarts, or is asked to restart | no | |
| W7 | Projects match by exact configured path, and unmentioned role flags stay off (`selection.js:9-14,403-490`) | What "on by default" looks like when `native_runtime` is absent, and what happens to an existing hand-written block | no | |
| W8 | Six machine test files, plus the shared service fixture used by about 165 test bodies, assume terminals when nothing is configured (MAP.md, Tests tied to the current default) | Keep terminal fixtures explicit rather than rewriting each test | no | |
| W9 | Docs that call this a pilot or tell people to set flags by hand: `machine/API.md:497,523-553`; `docs/guide/threads.md:102,264,268,342,381,397,407-413`; `docs/guide/agents-and-models.md:13,41,71-81,100`; `docs/guide/assistant-and-project-lead.md:175`; `docs/guide/README.md:9,101,128`; `protocol/app/cards.md:266,284`; `protocol/app/cards-lead.md:500`; `protocol/app/lead.md:479`; `protocol/tools.md:131-133` | Update with the change | no | |
| W10 | An older AI program than the minimum (Codex 0.178.0, Claude 2.1.348, Kimi 2.10.1, Antigravity 1.5.31, Pi 1.10.0) cannot run without a terminal | What a machine with older programs does on update | no | |
| W11 | A fresh install writes `machine.json` without `native_runtime`, and an update leaves an existing file alone (`install.sh:210-230`), so the default must live in code, not in the installer | Covered by W7's design | no | |
| W12 | Ordinary native builds do not need bubblewrap; only the old isolated check does (`machine/API.md:533-540`). Nothing installs it | The default must not depend on it | no | |
| W13 | Updating the hub's machine is not shown to update a second machine such as WSL | A new hub with an older machine, and the reverse, must keep starting agents one way or the other | no | |
| W14 | Mac checks run only the native unit tests. The closest whole scripted build is `viewer/test/app-planning-remote-single.test.js` with `test-support/native-planning.js`. Intel Mac takes about 10 of its 30 minutes | Add it to the Mac checks, and confirm it passes there | no | |
| W15 | Problem reports omit the runner's `fault` and `stopped` rows, start errors and the text of start problem cards (`viewer/app/problem-report.js:13-52,339-364`; `machine/lib/native/runner.js:220-238,371-386`). The reasons are fixed labels, but `owner.json` beside them holds a key and paths | Add only the fixed reasons, exit code or signal, and never `owner.json` or an AI program's own output | no | |
| W16 | No real WSL build without terminals has been run; round 3 tried tools there only | A real build on WSL before the WSL default is on | no | |
| W17 | Claude is given an explicit tool list without `Agent` or `Skill`, and `--strict-mcp-config` drops personal servers (`connectors/claude/native.js:16-23,88-89`). A helper's text would pass through the same event reader as the lead's (`connectors/claude/native.js:62-69`) | How each AI exposes helpers, skills and personal servers in the mode Wheelchair uses, tried on the installed versions; helper text and activity must not be taken for the lead's | yes | |
| W18 | Pi runs with `--no-extensions --no-skills` (`connectors/pi/native.js:312-316`). Codex reads its own config, so it may already load personal servers; not confirmed | Same trial as W17 | yes | |
| W19 | Installed on hearth: 14 personal Claude skills; one personal Codex tool server (Linear); Claude's Linear entry belongs to the home folder only, so terminals in projects do not load it. Antigravity's personal servers could not be read | Whether a trial can use them | no | No: D4, trials use throwaway ones |
| W20 | Claude and Antigravity read-only helpers have no web access without a terminal (`connectors/claude/native.js:88-89`, `connectors/agy/native.js:14-19`), which matters most for researchers | Compare with the terminal launch and match it | no | |
| W21 | No Open terminal button and no app-triggered compaction (`machine/service.js:4193`) for these agents | Whether the app needs compaction for long threads, given each AI compacts by itself | no | |
| W22 | Terminal Claude also loads the tool servers connected to the signed-in Claude account (Google Docs, Quantiiv and others on the work account). `--strict-mcp-config` drops these too | Whether they count as personal tool servers under D3; Claude has a setting that turns them off | yes | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The live thread fe85c7628f70 (splitting large files) was asked about in round 1 and the answer was to keep the plan as it is. It still has no plan | An overlap already asked is not asked again | defaulted |
| D2 | Settings gets a switch per machine for going back to terminals, shown for every machine (Linux, WSL, Mac). New agents follow it right away; a running thread follows it when its lead restarts | One tap to recover on any machine, for about the cost of a Mac-only switch (card 6b11d908) | user |
| D3 | Built-in helper agents, Claude and Pi skills, and personal tool servers all work before the switch, wherever a trial shows the AI supports it safely; any that cannot is told to Collin before the build | Friends would lose them silently in an automatic update (card f98843e7) | user |
| D4 | No trial or test uses Linear. Collin wants it gone from hearth, along with Claude skills unrelated to Wheelchair; that cleanup is separate from this plan's code. Trials use a throwaway tool server and skill | Collin's words on card f98843e7 | user |

## Spec

Not written yet.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

None yet.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-28 — At Collin's choice (card 5d2a5ea5) the lead removed Linear and all Claude skills from hearth, on both Claude accounts, and turned off Claude's skill and plugin syncing there (`syncClaudeAiSkills`, `syncClaudeAiPlugins`). No repository change. W19's inventory no longer applies.
