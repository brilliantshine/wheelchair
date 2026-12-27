---
slug: terminal-free-gaps
date: 2026-12-26
implemented-by: GPT Standard (gpt-6.1-terra) and GPT Heavy (gpt-6.2-sol); small integration fixes by the sub-lead (Claude)
verified-by: [Gemini Heavy (gemini-4-neon)]
---

# Completion Report — Terminal-free agents, close the gaps

The verified commit is a2284ae3d. Every row was written in this run unless it says otherwise. Line numbers are for the commit this report is on. Test files: NP = `machine/test/native-providers.test.js`, MR = `machine/test/multi-repo-workspace.test.js`, NR = `machine/test/native-runner.test.js`, CL = `machine/test/comparison-launch.test.js`, TM = `machine/test/tool-machine-run.test.js`, RS = `viewer/test/app-planning-remote-single.test.js`, PI = `viewer/test/app-native-pilot.test.js`.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Behaviour 1, groups; `groupBinding` | this run | `machine/lib/native/selection.js:97`, used by `documents.js`, `edit.js`, `shell.js:9` | NP `enrolled groups admit granted builds and bind each checkout to the parent`, `registered group leads remain discoverable without a member list`; MR `two threads on one group authorize only their own workspace` |
| Behaviour 1, stopped group lead | this run | `selection.js:148` | MR `stopped native group lead reuses its workspace across a base change`, `... refuses an absent or changed saved workspace before provisioning`; live grouped restart below |
| Behaviour 2, builds without bubblewrap | this run | `selection.js:127`, `:179`; `machine/lib/native/lead.js:358` | RS standalone and "sandbox workers and verifiers" variants, which now set no sandbox; CL `Claude launches comparison roles with shells and pins verifiers and drafters` |
| Behaviour 3, the grant | this run | `selection.js:16`, `connectors/pi/machine.js:89` | NP `command access follows enrollment, modes, and terminal access`; NR `enrolled ordinary bypass sessions save a full or read command grant` |
| Behaviour 4, own file and web tools | this run | `connectors/claude/native.js:83`, `connectors/pi/native.js:68`, `connectors/kimi/native.js:6`, `connectors/agy/native.js:18`, `connectors/native-acp.js:15` | NP `native adapters own exactly the granted file and web tools`, `Claude and Pi launch with exactly their granted tools...`, `kimi`/`agy` `approves exact recorded own tools and refuses other names`; C1, C2 |
| Behaviour 4, images | this run | `machine/service.js:1154`, `machine/lib/native/attachments.js:137` | MR `granted sessions read their group images and temporary images without widening card sources`; C1 |
| Behaviour 5, script tools | this run | `machine/service.js:66` | TM `native tool roles run keyed scripts through the machine and shell`; RS standalone build (keyed script past the first wait) |
| Behaviour 6 and Launch text | this run | `machine/lib/native/tools.js:289`; saved and replayed in `lead.js:197`, `runner.js:87`; hub recovery text `viewer/app/sessions.js:313` | NR `native command profiles register the role's exact Wheelchair and own tools`, `agy first-prompt steering names only admitted profile tools...`; PI `native Antigravity command refusal delivers the granted tools in its follow-up` |
| Behaviour 7 and Limits | this run | `tools.js:931`, `connectors/native-acp.js:124`; existing shell limits unchanged | NR `settled tool calls release capacity and pending writes release it when they finish`; NP `kimi`/`agy` `releases finished calls and keeps an open call` |
| Grant: config, ignored keys, Linux-only sandbox | this run | `selection.js:365` | NP `machine runtime ignores legacy group and shell lists and handles platform sandbox` |
| Grant: saved answer and older records | this run | `lead.js:358`, `runner.js:89`, `shell.js:9` | MR `shell authority follows the saved grant and each group checkout`; NR `native lead retains document, shell and restart access across a branch rename` |
| Existing flags, `build_merges` off | this run | `selection.js:127`, `lead.js:461` | NP `disabling build merges preserves comparison sub-lead admission by provider`; CL (comparison sub-lead has no merge tools) |
| Admission of children and replacement workers | this run | `selection.js:179`; `machine/service.js:2197`, `:2211`, `:2235` | MR four replacement tests from `:581` to `:730`; RS `a standalone native replacement continues on the stopped worker checkout and removes it` |
| Authority for each command, pin and HEAD | this run | `shell.js:9`, `selection.js:135`; pin saved at `lead.js:505`, shown in `tools.js` `relay` | MR `verifier shell reports launch pin and current commit in single and group checkouts`, `shell refuses changed records, builds and repositories`; CL |
| Researcher and drafter route | this run | `machine/service.js` `gitOperation` and the drafter gate in `handle` | MR `researcher and drafter authorize shell without gaining git writes` |
| Profiles with the shell; `streamProfile` | this run | `tools.js:72`, `:948`; `lead.js:458` | NR profile matrix (all 24 profiles, by exact name); CL; RS |
| Shell environment, token removal, line limit | this run | `lead.js:366`, `runner.js:420`, `runner.js:434` | CL (service-only variable, redacted token, two frames over 1 MiB); NR `unrestricted Codex starts with a full shell grant and its short provider environment` |
| Boundaries: no grant for `auto`, sandboxed Codex, assistant, project leads and helpers | this run | `selection.js:16` | NP `command access follows ...`; NR `Codex without a grant sends its existing worker tools`; CL (`auto` keeps the sandbox tools and text) |
| Edge case: restart during a command | this run (proof) | existing runner, `shell.js:9` | PI `native shell job survives a machine service restart and the next command is authorized` |
| No `native_runtime`: launches unchanged | pre-existing, checked | `selection.js:365` returns the options untouched | NP `Pi terminal reviewer arguments remain unchanged without native runtime`, config test |
| End to end 1–5, single and group | this run (tests) | `test-support/native-planning.js` | RS `a standalone native build commits, merges, verifies and reports through its sessions`, and `... across repositories` |
| Check 19, first IDEA.md then a mapper | this run (tests) | existing document tool | RS `a native lead saves its first IDEA.md and starts a mapper`, and `... across repositories` |
| Docs, routers and guide | this run | see Routers | T7 report; picker suites all exit 0 |

## Check Once Built

| # | Result | How |
|---|---|---|
| C1 | **Passed for real** on Claude, Kimi, Antigravity, Codex and Pi, and on Claude in a two-repository group. A real Pi reviewer also read a file with its own tool, opened a PNG and named its four colours, and had no command line | `test-support/smoke/native-build-live.js`: isolated hub and machine service, scratch project, real programs. The worker edits with its own tool, runs the test, commits and reports; the verifier opens the committed PNG and runs the test. Pi ran after its expired key was renewed; see the live runs below for its model. The reviewer ran from a throwaway script |
| C2 | **Passed for real** on Claude (`WebSearch`), Kimi (`WebSearch`) and Antigravity (`search_web`) | A throwaway script started a real native lead in an isolated hub and machine service and asked for one search. Each program's own transcript shows the call |
| C3 | **Could not run.** No Mac is visible from hearth, the WSL machine refuses SSH (port 22), and the other hosts fail host key verification | The macOS path is covered with a stubbed platform only (NP config test). WSL has no coverage beyond Linux |
| C4 | **Passed with a scripted program** and a real restart of an isolated service | PI `native shell job survives a machine service restart...`: the old command returns its output and exit 17, and the next command is authorized by the new service |

## Deviations from plan

- T6, T7 and T8 were split out of T1 and T5 (Log). The Spec did not change.
- `test-support/smoke/native-provider-thread-live.js` and `machine/test/native-providers.test.js` were edited outside the Spec's task table, with the lead's agreement (Log).
- The comparison test variants keep the words "sandbox workers and verifiers" in their names, though they now run on the shell profiles.

## Routers

- `machine/AGENTS.md`: the rows for `tools.js`, `shell.js`, `selection.js` and `project-mcp.js` name their owners (tool profiles, command authority, `commandAccess` and `groupBinding`, `TOOL_ROLES`).
- `connectors/README.md`: `ownTools(access)` and `terminalAccess(role)`, and how each provider applies them.
- `machine/API.md`, Installed native enrollment: the saved grant, group binding, pin and HEAD, image reads, ignored keys and limits.
- `docs/guide/threads.md` (Commands and tools without a terminal), indexed in `docs/guide/README.md`. `Source:` lines shifted by this build were remapped by script; the sub-lead compared all 1,551 references with the comparison commit. Citations that were already unrelated to their claim there were re-found or removed.

## Validation evidence

Live runs (exit codes, last line of each log):

```text
--live --claude   exit 0  Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive
--live --kimi     exit 0  Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive
--live --agy      exit 0  Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive
--live (Codex)    exit 0  Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive
--live --claude, WHEELCHAIR_SMOKE_ALL_ROLES=1 WHEELCHAIR_SMOKE_MULTI=1
                  exit 0  Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive
--live --pi, qwen/qwen3.5-9b (the script's model)
                  exit 1  Every step passed and the verifier's hash was right, but the model wrapped it in extra text; the script accepts only the hash
--live --pi, deepseek/deepseek-v4.1-flash-1017 (throwaway copy of the script, only the model changed)
                  exit 0  Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive
Pi reviewer, qwen/qwen3.5-9b (throwaway script)
                  exit 0  access read; read ok; wheelchair_read_attachment ok image/png; "NO COMMAND LINE"
native-provider-thread-live.js --live claude --multi-restart
                  exit 0  claude preserved both worktrees, answered after restart and archived
```

Web search (C2), tool calls from each program's transcript:

```text
claude  WebSearch {"query": "Node.js release schedule", "mode": "standard"}
kimi    WebSearch
agy     search_web
```

Spec validation commands:

Run on d4a6c832b; only documentation has changed since.

```text
$ node --test NP MR connectors-contract
# tests 138
# pass 138
# fail 0
# skipped 0
$ node --test NR CL TM
# tests 162
# pass 162
# fail 0
# skipped 0
$ npm --prefix viewer test -- RS PI
# tests 69
# pass 69
# fail 0
# skipped 0
```

### Full run and later checks

Full run by the sub-lead on a2284ae3d, the commit the verifier passed. The runner reuses passing results for test files whose inputs did not change, so most files came from its cache and only the rest ran again. No failures, so none had to be checked on main.

```text
commit a2284ae3da022d9be8bc2346d3de5f9b186dd344
suite viewer-browser exit 0 seconds 93
suite viewer-node exit 0 seconds 14
suite machine exit 0 seconds 2
suite test-support exit 0 seconds 55
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

Verification attempt 1 (Gemini, one verifier): PASS on a2284ae3d with no gaps. Three `native-runner.test.js` tests could not run inside its own sandbox (nested bubblewrap); that file passes here and in the full run.

## Known gaps / residual risks

- macOS and WSL have not run at all.
- `native-build-live.js --live --pi` can fail on its default small model because the verifier's answer must be only the hash.
- One rare path from planning is accepted: the machine service stopping in the instant between accepting a no-build replacement worker's launch and saving it (PLAN.md, Accepted Risks).
- `machine/test/service.test.js` has timing-sensitive tests. `failed and unknown legacy helper stops preserve the original message-start chain` failed twice for one worker and passed in five later runs here. An unchanged copy of the comparison commit failed a different test in that file once in two runs.

## Remediation rounds

None needed.
