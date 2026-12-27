---
slug: terminal-free-gaps
status: verifying
created: 2026-12-26
---

# Every project can run its agents without terminals

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | A lead that saves its first IDEA.md with a plain commit cannot start any helper and gets no hint why (`machine/lib/native/documents.js:185`); it cost this thread two failed mapper starts | A message at that check naming the missing step | no | Moved to round 3 with the other cannot-start messages (D5) |
| W2 | A native mapper had no session token, so `wc.js git fetch` failed and it stopped with its map unfinished | Role instructions must match the tools each native profile has (earlier design, section 3) | no | Spec, Behaviour 3 and 8 |
| W3 | Kimi and Pi do not load `.mcp.json` in a terminal either (MAP.md, MCP and trust by provider), so IDEA.md's "same tools" does not promise it for them | State the promise per provider in the Spec | no | Spec, Behaviour 6 |
| W4 | Whether a provider loads the user's own MCP servers, or acts without asking permission, is not established from source (MAP.md, Not checked) | Settle for each provider the Spec relies on | no | The Spec relies on neither: Wheelchair approves only named servers, and user-level servers wait (D13) |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The plan is thorough (card ef6b2d50-515a-4cd0-113f-2489357f5c38) | Round 3 puts every project on this | user |
| D2 | The idea is confirmed (card e085e9a3-c5a0-33ce-9a78-6ab24b1d0f00) | | user |
| D3 | Terminal-free agents keep the access terminal agents have today; a narrower mode stays narrower. Carried from the earlier design's D2 | Collin chose it when the switch was first planned, and IDEA.md, Constraints, repeats it | user |
| D4 | The live thread fe85c7628f70 (splitting large files) was already asked about in round 1, and the answer was to keep the plan as it is. It has no plan yet, so nothing has changed | An overlap already asked is not asked again | defaulted |
| D5 | Round 2 is split in two (card ee29da49-b66d-0d68-8389-4de9b04f0001). This round: multi-repo groups, every role in every kind of build, and project tools. Round 3: agents that cannot start (including whether another AI or a terminal takes over, version messages and W1) and Kimi mid-turn reports. Round 4: the switch. IDEA.md is changed to match | One pull request for all of it is too broad to check (MAP.md, planning size), and this half decides what agents can access | idea-change |
| D6 | A group is authorized by its enrolled primary and the workspace the machine built for the thread, not by a list in `machine.json` (planning result 611157f6-68f9-77f6-cd60-580e308a0984) | Terminal agents in the same thread already work in every member. Requiring every member to be enrolled would stop groups whose terminals work | defaulted |
| D7 | Agents run commands through `wheelchair_shell`, with one small file tool, in place of the isolated bubblewrap copy. Alternatives: each provider's own tools (five permission models, `wc.js` fails because the CLI has no token, and background commands escape cancellation) and keeping the isolated copy (Linux only, no network or installed packages, so most suites cannot run) | One owner, same behaviour on every platform. Trade-off: a verifier tests a real checkout it could change, as in a terminal | defaulted |
| D8 | Every ordinary role whose terminal has a command line gets the shell, so mappers, designers, researchers, reviewers and planning drafters are included. The draft gave it to four roles and asked about three more | D3 and IDEA.md already promise the same access, so there is nothing to ask. A mapper in this thread stopped early for lack of it (W2). Collin is told at approval | defaulted |
| D9 | Standalone builds keep the parent, build and checkout checks that comparison builds have | Treating their children as unguarded would drop the check that a child belongs to its parent's build | defaulted |
| D10 | One module prepares project tools for terminal and native launches. Alternative: a parser in each connector | Key, Windows and failure rules stay in one place. The risk is changing terminal launches, held by byte-identical fixtures | defaulted |
| D11 | Native Claude gets Claude's own web search and fetch. The draft left them out | IDEA.md promises the same tools, researchers need search, and the CLI takes a list of built-in tools (`claude --help`, `--tools`) | defaulted |
| D12 | The assistant and project leads keep today's scoped tools | They already run natively wherever `special` is on, and this round is about project work | defaulted |
| D13 | User-level tool servers and provider helper agents stay out of this round and are settled before round 4 (card 4a951034-9e90-df79-7e09-e4d8b16cce41). IDEA.md, Not doing, says so | On hearth the only personal server found is Linear, which Claude does not load in project folders today | idea-change |
| D14 | Project tool servers (`.mcp.json` and folder servers) and the Windows half of a launch move to round 3 (card 596927b6-2500-fe75-5fd2-b54a5aa13b48). D10 moves with them. Script tools from the tools folder stay. IDEA.md is changed to match | Review round 1: this half and the command line are separate jobs, and passing servers their keys safely needs its own design | idea-change |
| D15 | Claude and Pi skills are treated like the extras in D13: out of this round, settled before round 4, and Collin is told at approval. Kimi and Antigravity web access is checked in the build and approved by exact tool name where the program asks | F6. Same kind of provider extra as D13 | review-round-1 |
| D16 | Agents edit files and use the web with their AI's own tools; Wheelchair adds no file tool. Supersedes the file-tool half of D7 (planning result 46ef53cf-eceb-d8c4-4da3-26acd3f50450). Alternative: one Wheelchair file tool for every AI | Less to build, familiar to each AI, and closest to a terminal. D7's reasons against own tools are about commands, which still go only through the shell. Trade-off: Kimi and Antigravity tools are approved by exact name, and the shell is the fallback | review-round-1 |
| D17 | A worker that replaces a stopped one may take over its checkout. The draft left this for round 3 | A killed worker is normal use, and in standalone builds it would stop the work | defaulted |
| D18 | The machine-wide shared tools copy joins the round 3 tool work | IDEA.md promises the project's own tools folder | defaulted |

## Spec

Code is cited by file and function. MAP.md has the line numbers.

"Native" means an agent without a terminal. "The shell" means `wheelchair_shell` and `wheelchair_shell_wait`. "Bypass" is `permission_mode: 'bypass'` with Codex unrestricted, which every hub start sends (`viewer/app/sessions.js`, `buildStartBody`). "Own tools" are the file and web tools built into a provider's program.

### Behaviour

This applies only to projects enrolled in `native_runtime`. With no `native_runtime`, launches, arguments, files and refusals are unchanged.

1. **Groups.** A thread on any registered multi-repo group whose primary repository is enrolled runs all its ordinary roles natively. Nothing in `machine.json` lists the group. A launch is refused when the group's members, order, paths or checkouts differ from those saved on the session, or a child's group differs from its live parent's. Base branches are not compared. A stopped group lead restarts in its saved workspace when every member checkout still matches.
2. **Builds.** Comparison builds, standalone planned builds, small-fix verifiers and steps-only verifiers start natively on every selected provider, on Linux with or without bubblewrap, macOS and WSL.
3. **Commands.** In a bypass session every ordinary role has the shell: lead, planning and build sub-lead, worker, verifier, reviewer, researcher, mapper and designer. The one exception is a Pi reviewer, which has no command line in a terminal either. Commands run in the session's checkout, or the workspace root for a group.
4. **Files and web.** Wheelchair adds no file tool. Codex keeps its own tools. Sessions with the shell also get:
   - Claude: `Read`, `Edit`, `Write`, `Glob`, `Grep`, `WebSearch`, `WebFetch`.
   - Pi: `read`, `edit`, `write`, `grep`, `find`, `ls`. A Pi reviewer gets `read`, `grep`, `find`, `ls`.
   - Kimi and Antigravity: their own file and web tools, approved one call at a time by exact name. A request for any other name, including their own command tools, is still refused. If one of these programs runs its own commands without asking, that is no more than it does in a terminal and unchanged by this round; T2 records which do.

   Every role can open images with `wheelchair_read_attachment`, from the thread's uploads and from its own checkout and temporary folder. This allowance is for reading only; which files may be posted as cards does not change.
5. **Script tools.** Sessions with the shell use `wc.js tool list` and `wc.js tool run`, as terminals do. Leads, sub-leads, workers, verifiers and researchers may run tools that need keys. The tool's own `timeout_seconds` is the only limit; the agent waits with `wheelchair_shell_wait`.
6. **Instructions.** Every session with the shell, or with Pi's read tools, gets one "Commands and tools in this session" section, made from the grant that registers its tools.
7. **Long work.** Finished tool calls no longer use up a session's call limits. Existing shell limits stay: 4 commands at once, 16 kept, the last 32 KiB of output, no overall time limit, and SIGTERM then SIGKILL after 3 seconds at turn end, stop or archive.

```mermaid
flowchart TD
  A[An agent is about to start] --> B{Is its project turned on for running without terminals?}
  B -- no --> C[Start it in a terminal, as today]
  B -- yes --> D{Do its checkout, group and starter match what was saved?}
  D -- no --> E[Refuse and say why]
  D -- yes --> F{Does this role have a command line in a terminal?}
  F -- yes --> G[Give it commands and its AI's own file and web tools]
  F -- no, a Pi reviewer --> H[Give it reading tools only]
  G --> I[Tell it exactly what it has]
  H --> I
  I --> J[It works, and each command is checked again before it runs]
  J --> K[It commits and reports to whoever started it]
```

### The grant

`commandAccess(options, facts)` in `machine/lib/native/selection.js` answers `full`, `read` or `null`.

- **Facts, and nothing else:** `role`, `cli`, `permission_mode`, `codex_mode`, `assistant`, `project_lead`, `project_lead_helper`, `project`. `project` is `input.project_dir` before launch and `session.native_project` after. `preflight` runs before `startOptions` fills in default modes, so it must pass the normalized modes.
- **`full`** needs an enrolled project listed in `nativeShellProjects`, bypass, no read-only configuration, and none of assistant, project lead or helper.
- **`read`** replaces `full` when the adapter's optional `terminalAccess(role)` says so. Only Pi defines it, for reviewers.
- **Config.** `configured()` fills `nativeShellProjects` with every enrolled project, path-resolved. `coordinator_shell_projects` and `members` are type-checked, then ignored. Direct `--native` flags gain nothing. `sandbox` is type-checked, then passed on only on Linux, where a bad path still stops the service as today.
- **Saved answer.** `lead.start` saves the answer as `commandAccess` on the owner handle and sets the existing `coordinatorShell` when it is `full`. Each command requires the saved grant and the function's current answer. A handle saved before this change has no `commandAccess`. If its `coordinatorShell` is true it keeps its shell under the authority rules below; otherwise it never gains one.
- **Existing flags.** The grant decides commands only. `children`, `planning`, `builds`, `worker_writes`, `build_merges` and `documents` keep gating admission exactly as today, for both build modes. With `build_merges` off, a comparison build sub-lead that today's gates admit keeps today's `build-lead` or `build-lead-docs` profile, plus the shell.

### Admission

| Role | Checkout | Must match |
|---|---|---|
| Lead | the thread's | today's rules |
| Build sub-lead, mapper, designer, reviewer, researcher | the thread's, whoever starts them (`viewer/app/sessions.js`, `sessionRequest`) | parent's thread, instance, checkout, branch and group |
| Worker | its own, on its own branch | parent's thread, instance and group; differs from the parent's; `created_worktree`, or the recorded checkout of the stopped worker it replaces |
| Verifier | its own, detached | same as worker, without a branch |
| Planning drafter | its own, detached | today's planning rules plus the parent's group |

- Which role may start which stays as today (`viewer/app/sessions.js`). A build sub-lead starts workers, verifiers and researchers, and groups now accept those from it.
- A worker or verifier started by a build sub-lead must also carry that started parent's exact `comparison_build`. A researcher it starts carries none, as today. A `standalone` one must have no `comparison_report`. A `comparison` worker or verifier keeps today's report rules.
- A stream or ACP worker or verifier is admitted by `commandAccess` or by today's `canCheck`. `canCoordinate` accepts both modes.
- **Replacement workers.** `wc.js session start --replaces` works as in a terminal: the replaced worker
  must be stopped, in the same thread, and recorded on exactly that checkout and branch. The machine's
  own session records identify it, so the hub sends nothing new. `transferWorkerWorktree`
  (`machine/service.js`) moves ownership to a native replacement when its launch is confirmed, on the
  one path that normal and recovered starts share, with or without a build, in single repositories as
  well as groups. The sub-lead's launch text says to remove that checkout under the replacement's
  name, which overrides the role file. Terminal launches are unchanged.
- **Stopped group lead.** Every saved member checkout is checked before anything is provisioned. If one
  is missing or changed, the start is refused and nothing is created.
- `groupBinding(options, session, parent)` is the only group check. It uses `sameRepositories`, requires the primary to be the enrolled project folder and each member at `<workspace>/<alias>`, and compares a child with its parent. A member list from direct flags still restricts.

### Authority for each command

`shell.authorize` checks before every new command:

- **Everyone:** ready, still the same session record, `owners.matches`, not stopped, archived or being archived, and the grant.
- **Lead:** also `owner.restartProject === native_project`.
- **Sessions with a build:** also `comparison_launch === 'started'` and the saved build binding.
- **Thread checkout and workers:** the recorded branch, checkout and repository, in every member of a group.
- **Verifier and drafter:** checkout and repository only. `lead.start` saves the launch commit in a new session field, `native_pin`: a commit, or alias to commit for a group. `shell.authorize` returns it with the actual HEAD, and when they differ the command result shows both. A verifier may visit another commit, as in a terminal, and its launch text says to return to the pinned commit before reporting. The field stays out of `build.binding()`, so existing bindings hold.

The starter is not checked. A helper whose starter was stopped or replaced keeps working, as in a terminal.

`gitOperation` answers `authorize-coordinator-shell` first, then refuses every other operation from a researcher. The drafter route gate in `machine/service.js` lets `/v1/agent/git` through only for that one operation; every other drafter git request stays refused. The operation keeps its name because running sessions use it.

### Profiles with the shell

| Role | Build | Profile | Commits | Reports | Its work is merged by |
|---|---|---|---|---|---|
| Sub-lead | comparison | `build-integrator`, or `build-lead` with `build_merges` off; `-docs` as today | as today, or `wc.js git` | `wheelchair_result` | the lead, as today |
| Sub-lead | standalone, none | `sub-lead` without `wheelchair_result`, `wheelchair_worker_start` and every comparison tool, including `wheelchair_intake_comparisons` and `wheelchair_publish_comparisons` | `wc.js git` | `card.js result`, task `build` | the lead, as today |
| Worker | comparison | `build-worker`, every provider | `wheelchair_git_commit` | `wheelchair_build_result` | `wheelchair_worker_merge` |
| Worker | standalone, none | `worker` without `wheelchair_result` | `wc.js git commit` | `card.js result` with `report` and `commit`, or `commits` by alias in a group | the sub-lead: `wc.js git merge`, then `worktree-remove` |
| Verifier | any | `verifier` | never | final answer | not merged |
| Reviewer, researcher | none | today's | never | final answer | not merged |
| Mapper, designer | none | today's | document tools, or `wc.js git commit` for a file over their 120 KiB limit | today's | not merged |
| Drafter | none | `planning` | never | `wheelchair_planning_result` | not merged |
| Lead | none | today's | `wc.js git`. When the session has `wheelchair_document`, a new plan's first IDEA.md must go through it; after that, either | cards | not merged |

- `streamProfile` (`tools.js`) admits every profile in this table when the grant is saved. Today it leaves out `build-worker` and plain `build-integrator`, which would start with no Wheelchair tools.
- Every row adds the shell. Verifier and reviewer also gain `wheelchair_read_attachment`.
- None of these sessions is offered `wheelchair_edit`, `wheelchair_check` or `wheelchair_project_tools`. They do not set `native_edit_base`. Only comparison sessions set `native_merge_branch`.
- Standalone sub-leads start helpers with `wc.js session start`, as in a terminal.
- Final-report capture is unchanged: the runner saves the last non-progress message for `verifier`, `reviewer` and `researcher` (`machine/lib/native/report.js`), and text before a tool call stays progress.
- The session token is removed from the provider's environment whenever the shell is granted. The shell has it and keeps redacting it from output.
- The shell's environment is what a terminal launch from the same service inherits, plus `launchEnv`, so variables such as `SSH_AUTH_SOCK` and proxy settings work. It is passed to the runner privately and never journaled. The provider program keeps today's short list.
- The runner's stdout line limit is `MAX_MEDIA` for these sessions, because a program's own image read can exceed 1 MiB and would stop the runner.

### Launch text

`describeSession(facts)` in `tools.js` writes the section: tool names, own tools, the folder commands run in, that `wc.js` and `card.js` work only inside `wheelchair_shell`, the commit, report and merge lines from the table above, and that built-in helper agents are unavailable, so the no-scout rules apply. It also says that `wc.js tool list` shows the project's script tools, `wc.js tool run` runs one, and `wheelchair_shell_wait` waits for it. A Pi reviewer is told it has no command line. The text is saved on the owner handle.

- It replaces `shellInstructions`, `nativeToolSteering`, and the "CLI is read-only", "No network", `wheelchair_edit`/`wheelchair_check` and "Do not invoke card.js" sentences.
- Normal start and delayed initialization (`submit`, kind `initialize`) both use the saved text.
- Antigravity recovery reads `agyTools`, so that list includes its approved own tools. The hub's recovery text (`viewer/app/sessions.js`), which today drops every name outside `wheelchair_*` and allows only those tools, names the approved ones too.
- The verifier's "Return the complete verification report as your final answer" line stays.
- Sessions with no grant keep today's text.

### Limits

- **Runner calls.** When a turn settles, its finished entries leave `calls` and `writes` in `tools.create`; pending ones leave when they finish. Within a turn a repeated call still returns its first result. A repeat from a settled turn is refused because that turn is no longer active. `wheelchair_shell_wait` is not recorded, since repeating it is harmless.
- **ACP calls.** `connectors/native-acp.js` drops a call from its 128-entry map once its update says completed or failed.

### Boundaries

- No session gets access its terminal lacks. `auto` sessions, sandboxed Codex, the assistant, project leads and their helpers keep today's tools and refusals.
- Own file tools can reach outside the checkout, as in a terminal.
- `documents.js` keeps deciding which plan files `wheelchair_document` may write.
- Enrolling a project after this round means adding its path to `projects` and restarting the machine service, where the other flags are already set.

### Edge cases

- **Service restart during a command:** the session keeps its tools; the next command is rechecked.
- **Two threads on one group:** each is checked against its own workspace.
- **Session started before the update:** it keeps its saved tools, text and binding until restarted.
- **Kimi or Antigravity own tool that cannot be matched exactly:** it stays refused. The shell can still read and write files, and `wheelchair_read_attachment` opens images.

### Non-goals

`.mcp.json` and folder tool servers, the Windows half of a launch, Claude and Pi skills, what happens when an agent cannot start, version messages, Kimi mid-turn reports, the machine-wide shared tools copy that terminal launches prepare, the default switch, moving running threads, provider helper agents, user-level servers, deleting `check.js` and `edit.js`.

### Owners

| Rule | Owner | Callers |
|---|---|---|
| Same group | `selection.js` `groupBinding` | `select`, `canCheck`, `stoppedLeadRestart`, `documents.workspace`, `edit.authorize`, `shell` |
| Who gets commands | `selection.js` `commandAccess` | `preflight`, `select`, `shell`, `lead.js` |
| A role with no command line in its terminal | adapter `terminalAccess` (Pi) | `commandAccess` |
| Own tool names for each access level | adapter `native.ownTools` | that adapter's launch or approval, `describeSession` |
| Authorizing, running and cancelling commands | `shell.js` | `gitOperation`, `tools.js` |
| Tools per profile and their description | `tools.js` | `lead.js` |
| Roles that may run keyed tools | `TOOL_ROLES` in `machine/lib/project-mcp.js` | `machineKeyedTools` |

### Tasks

T2, T3 and T4 run in parallel after T1 and share no file.

| # | Objective | Files | After |
|---|---|---|---|
| T1 | Grant with normalized modes, group check, admission, config, stopped group lead check before provisioning, worker checkout transfer, connector contract for `terminalAccess` and `native.ownTools` | `machine/lib/native/{selection,documents,edit}.js`, `connectors/{contract.js,README.md}`, `connectors/pi/machine.js`, `machine/service.js` (start and checkout paths); `machine/test/{native-providers,multi-repo-workspace,connectors-contract}.test.js` | none |
| T2 | Own tools for Claude and Pi. For Kimi and Antigravity, first record the real tool names and whether they ask permission, then approve by exact name. Drop finished ACP calls | `connectors/{claude,pi,kimi,agy}/native.js`, `connectors/native-acp.js`; `machine/test/native-providers.test.js` | T1 |
| T3 | Command authority and its return value (pin and HEAD), researcher and drafter route, keyed tools for `TOOL_ROLES`, workspace images for every granted role | `machine/lib/native/{shell,attachments}.js`, `machine/service.js` (agent routes); `machine/test/{multi-repo-workspace,tool-machine-run}.test.js` | T1 |
| T4 | Profiles and `streamProfile`, `describeSession`, saved text, `native_pin`, shell environment, token removal, line limit, call clearing | `machine/lib/native/{tools,lead,runner}.js`, `test-support/native-planning.js`; `machine/test/{native-runner,comparison-launch}.test.js` | T1 |
| T5 | Antigravity recovery text in the hub, end-to-end builds, routers, API and guide | `viewer/app/sessions.js` (recovery text only), `viewer/test/{app-planning-remote-single,app-native-pilot}.test.js`, `test-support/native-planning.js`, `machine/{AGENTS,API}.md`, `docs/guide/` with its `Source:` lines | T2, T3, T4 |

### Validation

```bash
node --test machine/test/native-providers.test.js machine/test/multi-repo-workspace.test.js machine/test/connectors-contract.test.js
node --test machine/test/native-runner.test.js machine/test/comparison-launch.test.js machine/test/tool-machine-run.test.js
npm --prefix viewer test -- test/app-planning-remote-single.test.js test/app-native-pilot.test.js
```

**End to end (T5).** Extend the existing build variants in `app-planning-remote-single.test.js`, which run a real hub and machine service with real git and scripted providers. Add a standalone build in one repository, with a Claude worker and verifier, and one in the two-repository group, both without bubblewrap. Also run the existing "sandbox workers and verifiers" comparison variants without bubblewrap, on the new profiles. Each standalone build must show:

1. The sub-lead starts a worker with `wc.js` in the shell.
2. The worker edits, commits and reports with `card.js`.
3. The sub-lead merges the commit and removes the worktree. For the group, the worker reports both members in `commits` and each lands in its own member.
4. A verifier's final answer reaches the sub-lead.
5. The build result reaches the lead.

**These fail on today's code:**

6. With no `members`, a lead, worker and verifier on a two-repository group are selected, and a document write succeeds.
7. A Claude sub-lead, worker and verifier with a standalone build are selected without bubblewrap.
8. A researcher and a planning drafter run a command; `commit` from either is still refused, and so is every git request from a drafter without the grant.
9. From a native worker's shell, `wc.js tool list` shows a keyed script and `wc.js tool run` runs it on the machine with its key, past the first shell wait, and the result comes back. A verifier and researcher may run it too; a reviewer may not.
10. A `sandbox` path in `machine.json` does not stop the service on macOS (platform stubbed). A direct `--nativePilotSandbox` still does.

**Also cover:**

11. A replacement worker starts in its stopped predecessor's checkout, is refused while that worker is live, and its checkout can be merged and removed under the new name, with and without a build. A terminal replacement keeps today's ownership. A group build sub-lead starts a researcher that runs a command. A stopped group lead with a missing member checkout is refused and the checkout is not recreated. Refused: a child whose group has one different path; a standalone child with another build, a stopped parent at launch, or a comparison report; a worker on another branch.
12. A helper still runs commands after its starter is replaced. An image opens from the session's checkout and temporary folder, and not from another session's; posting a card from the temporary folder is still refused.
13. A verifier at another commit runs commands and sees both commits.
14. No grant for `auto`, sandboxed Codex, a read-only configuration, the assistant, a project lead or its helper. `read` for a Pi reviewer. `full` once per provider kind.
15. More than 128 finished ACP calls in one prompt, and more than 4,096 runner calls across turns, still allow the next. A repeated call in one turn returns its first result.
16. An own tool is approved only by exact name, current session, turn and call; a command tool is refused.
17. Delayed initialization sends the saved text, every tool it names is registered or an own tool, and it names the `wc.js tool` commands. After a real scripted Antigravity refusal through the machine, the hub's recovery text lists the approved own tools as allowed, and the refused tool is absent from that list.
18. A variable set only in the service's environment reaches the shell and not the provider. The token is absent from the provider's environment and arguments, and redacted in shell output.
19. With no `native_runtime`, terminal launch arguments are unchanged. A session record saved before this change keeps a valid binding, and one with `coordinatorShell` still runs commands. With `build_merges` off, admission is as today and an admitted comparison sub-lead has no merge tools. A lead that saves its first IDEA.md with `wheelchair_document` can start a mapper; without that tool its text does not mention it.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| The machine service stops in the instant between accepting a no-build replacement worker's launch and saving that it did, so checkout ownership may not move | Needs a restart inside a sub-second window. Normal and recovered confirmation share one specified path (J2) | review-round-4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | On each provider available, a real worker in an enrolled scratch project edits a file with its own tool, runs a test, commits and reports; a verifier opens an image | planning |
| C2 | A real native Claude agent searches the web; Kimi and Antigravity do too, or the Done card says which cannot | planning |
| C3 | A real worker and verifier run on macOS and on WSL. If either is unreachable from hearth, the Done card says so | planning |
| C4 | After a real service restart, a running agent's earlier command can still be waited on and returns its output and exit status, and its next command runs | review-round-2 |

## Review Rounds

### Round 1 — 2026-12-26

**Input:** `962379249e5e7624c7848191cfcce3d7e7a2ecb3`. **Outcome:** unclean

**Changed since Round 0:** n/a (initial whole-Spec review)

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

Verdicts are recorded. The Spec fixes are written after the pending decision below.

| # | Lane | Reported | Finding | Lead verdict | Resolution |
|---|------|----------|---------|--------------|------------|
| F1 | both | blocking | `wheelchair_file` already posts a file card, so the new file tool needs another name | upheld | No new file tool (D16) |
| F2 | intent | major | Workers, verifiers, designers and reviewers off Codex cannot open an image their role rules require | upheld | Behaviour 4: every role opens images; T3 widens `attachments.js` |
| F3 | both | major, blocking | Keyed `.mcp.json` servers get their keys through the CLI environment in terminals; the Spec forbids that and names no other way | upheld | Moved to round 3 (D14) |
| F4 | both | major | Native launches skip the Windows preparation, environment and prompt lines, and the shared preparation contract leaves out provider filtering, the group's primary folder and readiness | upheld | Moved to round 3 (D14) |
| F5 | both | major, blocking | A standalone build has no stated profile, launch text, result route or merge route; today's text points at comparison-only tools | upheld | Profiles table; standalone builds use `wc.js` and `card.js` |
| F6 | intent | major | Web access on Kimi and Antigravity, and skills on Claude and Pi, are lost without the plan saying so | upheld | D11, D15, Behaviour 4, C2 |
| F7 | both | major | Validation proves selection, not a standalone or group build working end to end, and has no WSL row | upheld | Validation, End to end; C3 covers WSL |
| F8 | both | minor, major | Existing launch text, delayed initialization and Antigravity recovery would contradict the new instructions section | upheld | Launch text: one saved section for start, delayed start and recovery |
| F9 | intent | minor | A Pi reviewer also loses search | upheld | Pi reviewer gets `read,grep,find,ls` |
| F10 | intent | minor | The private-tools server that terminals add on Linux is not named | upheld | Moved to round 3 (D14) |
| F11 | mechanics | blocking | The machine's git route refuses researchers before shell authorization runs (`machine/service.js:7485-7488`), and no task owns it | upheld | Authority: answered before the role refusal; drafters' route added |
| F12 | mechanics | blocking | Runner profiles for shell workers, verifiers and standalone builders are undefined, including final-report capture | upheld | Profiles table; report capture stated as unchanged |
| F13 | mechanics | blocking | Group admission does not say which roles share the starter's checkout and which have their own | upheld | Admission table |
| F14 | mechanics | blocking | `commandAccess` has no defined input that preflight, selection, registration and execution all have | upheld | The grant: fixed facts, saved answer |
| F15 | mechanics | blocking | Runtime authorization for children without a build binding is undefined | upheld | Authority for each command |
| F16 | mechanics | major | The pinned commit of small-fix, steps-only and standalone verifiers is not recorded anywhere | upheld | `native_pin`, saved at launch |
| F17 | mechanics | major | File tool limits ignore the 128 KiB request cap and the refusal of empty strings | upheld | No new file tool (D16) |
| F18 | mechanics | major | The machine refuses keyed tool runs from native workers and researchers | upheld | `machineKeyedTools` uses `TOOL_ROLES`; T3 |
| F19 | mechanics | major | The keyed-tool time limit is set in several places | upheld | Script tools run through the shell, so the tool's own limit is the only one |
| F20 | mechanics | major | Approval by server name leaves name collisions, provider-visible names and resume open | upheld | Moved to round 3 (D14) |
| F21 | mechanics | major | The 4,096 cap that fills up is in `tools.create` and spans turns | upheld | Limits: entries cleared when a turn settles |
| F22 | mechanics | major | A `sandbox` path in a Mac's config stops the service before it can be ignored | upheld | The grant, Config: `sandbox` ignored off Linux |
| F23 | mechanics | major | Nobody owns the private server config file across resume, stop and service restart | upheld | Moved to round 3 (D14) |
| F24 | mechanics | minor | Pi's adapter answer needs its connector contract and router in T1 | upheld | Contract and router in T1 |

**Decision (round 1):** moved, D14 (card 596927b6-2500-fe75-5fd2-b54a5aa13b48).

### Round 2 — 2026-12-26

**Input:** `f12caa0574bd7278425fba262006a5e07570e69e`. **Outcome:** unclean

**Changed since Round 1:** `git diff 962379249 f12caa057 -- docs/plans/terminal-free-gaps/`
- IDEA.md: tool servers and the Windows setup moved to round 3 (D14).
- The Spec was rewritten, so all of it is in scope: no new file tool (D16), the grant, Admission,
  Authority, Profiles, Launch text, Limits, Tasks and Validation.
- Replacement workers may take over a stopped worker's checkout (D17).

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

| # | Lane | Reported | Finding | Lead verdict | Resolution |
|---|------|----------|---------|--------------|------------|
| G1 | both | major, blocking | Running sessions with a shell would lose it at the update | upheld | The grant, Saved answer; check 19 |
| G2 | intent | major | Agents are never told the script tools exist | upheld | Launch text; check 17 |
| G3 | intent | major | Leads are told they may save the first IDEA.md with a plain commit, which blocks their helpers | upheld | Profiles, Lead row |
| G4 | intent | major | The shell lacks the environment a terminal inherits | upheld | Profiles; check 18 |
| G5 | intent | major | No proof of comparison builds off Codex without bubblewrap | upheld | End to end |
| G6 | intent | minor | Built-in helper agents are unavailable but role rules mention them | upheld | Launch text |
| G7 | intent | minor | Large mockups exceed the document tool's limit | upheld | Profiles, Mapper and designer row |
| G8 | intent | minor | Standalone sub-lead keeps comparison tools and an unsuitable result tool | upheld | Profiles row |
| G9 | mechanics | blocking | Replacement worker ownership is not transferred in single repositories | upheld | Admission; check 11 |
| G10 | mechanics | blocking | A stopped group lead's missing checkout is recreated before it is checked | upheld | Admission; check 11 |
| G11 | mechanics | blocking | A comparison verifier could report on another commit than its pinned one | downgraded | Minor. A terminal verifier can do the same today: the hub binds the report from the round and its text, with no HEAD check in either case (`viewer/app/sessions.js`, report intake; `machine/lib/comparison-runtime.js`, `reporter`). Refusing commands would stop a verifier confirming a failure on the comparison commit. Launch text added |
| G12 | mechanics | blocking | `streamProfile` leaves out two promised profiles | upheld | Profiles; End to end |
| G13 | mechanics | blocking | Kimi or Antigravity might run their own commands without asking | downgraded | Minor. That is no wider than their terminals, which skip permissions, and this round does not change it. The Spec's claim is corrected in Behaviour 4 |
| G14 | mechanics | major | The hub's Antigravity recovery text drops approved own tools | upheld | Launch text; T5 |
| G15 | mechanics | major | Image reading would still refuse the temporary folder, or widen posting | upheld | Behaviour 4; check 12 |
| G16 | mechanics | major | Opening the git route also reaches drafters without the grant | upheld | Authority; check 8 |
| G17 | mechanics | major | Nothing tests the real script-tool path from the shell | upheld | Check 9 |
| G18 | mechanics | major | Group workers have no way to report two commits | upheld | Profiles; End to end |
| G19 | mechanics | major | Which existing flags still apply is unclear | upheld | The grant, Existing flags; check 19 |
| G20 | mechanics | minor | Service edits for T1 sit in T3 | upheld | Tasks |
| G21 | mechanics | minor | The starter sentence is broader than the hub allows | upheld | Admission |
| G22 | mechanics | minor | Waiting on a command across a service restart | check-once-built | C4 |

### Round 3 — 2026-12-26

**Input:** `9f479ee8375d8f19e87530d5f5bcedae5bf11f7c`. **Outcome:** unclean

**Changed since Round 2:** `git diff f12caa057 9f479ee83 -- docs/plans/terminal-free-gaps/`
- The grant: handles saved before the update; existing flags.
- Admission: who starts whom, replacement workers, stopped group lead.
- Authority: pin and HEAD, visiting another commit, drafter route.
- Profiles: `streamProfile`, standalone sub-lead tools, group result, mapper and lead rows, shell
  environment.
- Launch text: script tools, helper agents, Antigravity recovery in the hub.
- Behaviour 4: commands run without asking, image reading. Tasks, Validation and C4 to match.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

| # | Lane | Reported | Finding | Lead verdict | Resolution |
|---|------|----------|---------|--------------|------------|
| H1 | intent | minor | The sub-lead role file names the original worker when removing a replaced worker's checkout | upheld | Admission, Replacement workers |
| H2 | intent | minor | The ownership change could reach terminal launches | upheld | Admission; check 11 |
| H3 | mechanics | blocking | Researchers started by a build sub-lead carry no build, but the rule demanded one | upheld | Admission; check 11 |
| H4 | mechanics | blocking | With `build_merges` off, the profile table still gave merge tools | upheld | Existing flags, Profiles; check 19 |
| H5 | mechanics | blocking | The first IDEA.md rule named a tool some configurations lack | upheld | Profiles, Lead row; check 19 |
| H6 | mechanics | major | Replacement workers with no build had no point where ownership moves | upheld | Admission; check 11 |
| H7 | mechanics | minor | The Antigravity recovery check could pass without the real path | upheld | Check 17 |
| H8 | mechanics | minor | Nothing checks that posting images stays narrow | upheld | Check 12 |

### Round 4 — 2026-12-26

**Input:** `c8c6009a0302c9d5e764f2d5d19b59e0e03a8b0e`. **Outcome:** clean

**Changed since Round 3:** `git diff 9f479ee83 c8c6009a0 -- docs/plans/terminal-free-gaps/`
- The grant, Existing flags: the profile with `build_merges` off.
- Admission: which children carry a build; when a replacement worker takes over its checkout.
- Profiles: comparison sub-lead and Lead rows.
- Checks 11, 12, 17 and 19.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

| # | Lane | Reported | Finding | Lead verdict | Resolution |
|---|------|----------|---------|--------------|------------|
| J1 | both | minor, blocking | The `build_merges`-off sentence also seems to cover standalone sub-leads, which the profile table treats differently | downgraded | Minor. A non-default setting, and the profile table's standalone row is the more specific rule. Reworded in Existing flags and check 19 |
| J2 | mechanics | minor | The service stops between a no-build replacement worker's launch being accepted and that being saved | accepted-risk | Rare path; Accepted Risks |
| J3 | mechanics | minor | Check 17 forbids naming the refused tool, though the message must explain the refusal | upheld | Check 17 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Decide who gets commands, check groups, admit every role | `machine/lib/native/{selection,documents,edit}.js`, `connectors/{contract.js,README.md}`, `connectors/pi/machine.js`, `machine/service.js` (mode arguments), 3 test files | GPT Standard (gpt-6.1-terra), effort high | wc-c2933bae8877-worker-8 | Spec tests 6, 7, 10, 11 (admission), 14, 19 (selection) | done |
| T2 | Give each AI its own file and web tools | `connectors/{claude,pi,kimi,agy}/native.js`, `connectors/native-acp.js`, `native-providers.test.js` | GPT Standard (gpt-6.1-terra), effort xhigh | wc-c2933bae8877-worker-13 | Spec tests 15 (ACP), 16 | done |
| T3 | Check each command, open images, run keyed tools | `machine/lib/native/{shell,attachments}.js`, `machine/service.js` (agent routes), 2 test files | GPT Standard (gpt-6.1-terra), effort xhigh | wc-c2933bae8877-worker-14 | Spec tests 8, 9, 12, 13 | done |
| T4 | Tool sets, session instructions, private environment and limits | `machine/lib/native/{tools,lead,runner}.js`, `connectors/native-stream.js`, `connectors/codex/native.js` and `machine/lib/native/tool-client.js` (pass the saved `commandAccess` only), `test-support/native-planning.js`, 2 test files, `machine/test/native-providers.test.js` (granted expectations only) | GPT Heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-16 | Spec tests 15, 17, 18, 19 | done |
| T6 | Hand a stopped worker's checkout to its replacement, restart a stopped group lead | `machine/service.js` (start, checkout), `selection.js` `stoppedLeadRestart`, one call each in `lead.js` `start` and `build.js` `recoverRole`, 2 test files | GPT Heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-12 | Spec test 11 (replacement, group lead) | done |
| T5 | End-to-end builds: standalone, replacement worker, keyed script, first document | `viewer/test/app-planning-remote-single.test.js`, `test-support/native-planning.js` | GPT Heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-18 | Spec End to end | done |
| T8 | Refusal recovery through the machine, restart during a command, live script | `viewer/test/app-native-pilot.test.js`, `test-support/smoke/native-build-live.js` | GPT Heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-19 | Spec End to end, 17; C4 | done |
| T7 | Bring the routers, API contract and guide up to date | `machine/{AGENTS,API}.md`, `connectors/README.md`, `docs/guide/` with its `Source:` lines | GPT Standard (gpt-6.1-terra), effort xhigh | wc-c2933bae8877-worker-20 | Spec docs lines | done |

## Log

- 2026-12-26: Review round 4 clean. Ready check on hearth: hub and machine service answer and are active, both at `0a9a4a927` (origin/main); Codex preflight passed; Codex 0.180.0, Claude 2.1.358, Kimi 2.11.0, Antigravity 1.6.4 and Pi 1.10.0 installed. Nothing missing.
- 2026-12-26: Build started by sub-lead-6.
- 2026-12-26: Decomposed as the Spec's five tasks. C1 to C4 are owned by the sub-lead and run on the integrated build.
- 2026-12-26: T1 boundary widened by the lead: one service-owned method confirms bound and unbound launches and moves a replaced worker's checkout; `lead.js` `start` and `build.js` `recoverRole` each call it once. The Spec is unchanged.
- 2026-12-26: T1 attempt 1 (worker-6) stopped blocked on the boundary gap above and left no commits. Attempt 2 is wc-c2933bae8877-worker-7 on a rewritten brief, same tier.
- 2026-12-26: T1 attempt 2 (worker-7) stopped early with only the grant and adapter contracts done (`b3b1a5270`). Attempt 3 is wc-c2933bae8877-worker-8, starting from those files, effort raised from medium to high. The checkout transfer and stopped group lead moved to a new task T6 so each piece is smaller. Order: T1, then T6 with T2, then T3 with T4 (T6 shares files with both), then T5.
- 2026-12-26 — T1 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable in this session): worker-8, `47f1732b9`. Its three suites pass on a re-run (83 of 83). One existing shell enrollment test in `native-runner.test.js` now fails because the Spec retires `coordinator_shell_projects`; T4 owns it. Three admission differences for sessions without a grant were found at review and are corrected in T6.
- 2026-12-26 — Choice: T1, `configured()`: a `members` list without `planning` stays refused, as today, although the list is then ignored.
- 2026-12-26 — Choice: T1, `configured()`: `coordinator_shell_projects` needs only strings, no longer paths that are enrolled.
- 2026-12-26 — Choice: T1, tests: group admission cases share one fixture test.
- 2026-12-26 — Choice (sub-lead): all remaining workers run at effort high, because medium stopped early twice.
- 2026-12-26: T6 attempt 1 (worker-9) stopped with no edits. Attempt 2 is wc-c2933bae8877-worker-11: step-by-step brief, effort raised from high to xhigh.
- 2026-12-26: T6 attempt 2 (worker-11, effort xhigh) committed partial code (`f7f2ca798`) and stopped without the tests. Attempt 3 is wc-c2933bae8877-worker-12, one tier up, finishing that code from a reviewed list of what is left.
- 2026-12-26: T2 attempt 1 (worker-10) stopped with no edits. The sub-lead ran the live recording itself in a scratch folder (Claude 2.1.358, Kimi 2.11.0, Antigravity 1.6.4) and put the results in the brief. Attempt 2 is wc-c2933bae8877-worker-13, effort raised from high to xhigh.
- 2026-12-26: Recorded for Behaviour 4: Kimi runs some of its own commands without asking (`echo`, `ls`) and asks for commands that change files or writes outside the checkout. Antigravity asks before every command. Antigravity has web search but no web fetch. All three did a real web search in this recording, outside Wheelchair; C2 still needs a real native Claude agent.
- 2026-12-26 — T6 accepted (band: self, read by the sub-lead): worker-12, `aaabb69f1`. Its comparison of 155,520 admissions without a grant against the comparison commit shows no difference except replacement workers, which the Spec asks for.
- 2026-12-26 — Choice: T6, `machine/service.js`: the replaced worker's name is kept privately on the new session, so a recovered start can only take over that worker's checkout.
- 2026-12-26 — Choice: T6, `machine/service.js`: after the saved checkouts pass, provisioning may only reuse them, so one lost in between is refused and not recreated.
- 2026-12-26 — Choice: T6, `machine/service.js`: a build's replacement worker with a bad checkout is refused before provisioning even without a grant.
- 2026-12-26 — Choice: T6, tests: a scripted runner inside the process, with real HTTP, Git and saved records.
- 2026-12-26: T3 started beside T2 (no shared file). T4 waits for T2, whose tool names it needs.
- 2026-12-26 — T2 accepted (band: scout, read by the sub-lead because helper agents are unavailable): worker-13, `7c304ffbc`. Its suites pass after the merge (130 of 130).
- 2026-12-26 — Choice: T2, `native-acp.js`: a question to the user about an own tool says "Tool name()", not "Wheelchair tool name()".
- 2026-12-26 — Choice: T2, `native-acp.js`: an Antigravity request whose arguments are an array is not treated as an own tool.
- 2026-12-26: T4 started as wc-c2933bae8877-worker-15, beside T3.
- 2026-12-26: T4 boundary widened by the lead: `connectors/native-stream.js` and `machine/lib/native/tool-client.js` may pass the saved `commandAccess` into `available(...)`, so a Pi reviewer's `read` grant reaches its tool list. The decision stays in `tools.js`; a missing value gives today's list. At review, check that neither file gained a role or provider rule.
- 2026-12-26: T4 attempt 1 (worker-15, effort xhigh) stopped with partial edits that broke three existing tests. Attempt 2 is wc-c2933bae8877-worker-16, one tier up, on a brief that lists what was wrong with them.
- 2026-12-26: T4 boundary widened by the lead: `connectors/codex/native.js` may pass the saved `commandAccess` into its one `available(...)` call. Its `wheelchair_read_context` filter stays.
- 2026-12-26 — Choice (lead): T4, launch text: the session section leaves out `wheelchair_read_context` and `wheelchair_ack_context` for every provider, from one shared definition, with no Codex case in `describeSession`.
- 2026-12-26 — T3 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable): commit 2a48597ff. Re-run by the sub-lead: 82/82 in its two test files; `native-runner.test.js` 123/126, the three failures being fixtures T4 updates.
- 2026-12-26 — Choice: T3, `shell.js`: each group member's saved branch is compared with the session's branch before Git is asked.
- 2026-12-26 — Choice: T3, `shell.js`: archived, archiving and closing threads and ended sessions are all refused, through `archiveInputClosed`.
- 2026-12-26 — Choice: T3, `shell.js`: a test may shorten the first wait with `initialWaitMs`; the default stays 20 seconds.
- 2026-12-26 — Choice: T3, `shell.js`: `create` uses the environment it is given unchanged, so T4 sets `WHEELCHAIR_PROGRESS` and omits `WHEELCHAIR_TOOL_FILE`.
- 2026-12-26 — Choice: T3, `shell.js`: `eligible` stays as a thin shim for `lead.js` until T4 merges, then goes.
- 2026-12-26 — Choice: T3, `service.js`: a comparison sub-lead's image reads reuse its existing capture records.
- 2026-12-26 — Choice: T3, tests: role and purpose are changed on a fixture record, with extra cases for a Pi reviewer and a service restart; native owner liveness is stubbed in `tool-machine-run.test.js`. T5's end-to-end tests cover the real roles.
- 2026-12-26: The docs half of T5 is now its own task, T7, run after T5: separate files, and the guide's `Source:` lines depend on T5's final code. T5 also makes `shell.authorize` use `selection.matchesCheckout`, which T3 had partly repeated, and removes the `eligible` shim.
- 2026-12-26: T4 boundary widened by the lead: `machine/test/native-providers.test.js`. T2's assertion there expected a granted session to gain only its own tools; the Spec also gives it the image tool and the two shell tools. T4 names the three tools exactly and adds the Pi `read` case. Other expectations may change only for the same reason, each tied to a Spec line in its report. No no-grant assertion may change; the sub-lead checks this at review.
- 2026-12-26 — T4 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable): commit d52d304cc. No no-grant expectation changed. The worker committed e74578e7c after its result (the grant as its own argument to `available`, and a Pi reviewer test); the sub-lead reviewed it and brought it over as 268451940. Re-run by the sub-lead after the merge: 294/294 in six machine test files.
- 2026-12-26: Fixed at integration (348ec27f5): the new shell environment had dropped `WHEELCHAIR_PROGRESS=1`, which `full-run.sh` reads to print progress.
- 2026-12-26 — Choice: T4, `tools.js`: a call is active only while its turn is the runner's current or in-flight turn, and every call ID sharing one write is released with it.
- 2026-12-26 — Choice: T4, `tools.js`: the two differing commits appear on the command's own result; a later wait does not check HEAD again.
- 2026-12-26 — Choice: T4, `tools.js`: a runner saved before this change rebuilds the old shell environment from its single saved one.
- 2026-12-26 — Choice: T4, `lead.js`: `native_pin` is read from each real checkout, the drafter's included, not from the requested commit.
- 2026-12-26 — Choice: T4, tests: a real runner and real Git with a scripted Claude; command authorization and the sandbox probe are stubbed there. Shell wake timing is seen through a test-only preload.
- 2026-12-26: T5 started as wc-c2933bae8877-worker-17 at effort xhigh, because earlier workers on this model stopped early at lower effort.
- 2026-12-26: T5 attempt 1 (worker-17, effort xhigh) stopped when its standalone fixture failed twice at a `session_stop` call it did not diagnose. Its four sound commits were reviewed and brought over (692c65b4f, 3ed0bed3b, 62bcd6df8, 7553e0f9d): one checkout rule, the recovery text, the comparison variants without bubblewrap, and Codex's no-grant list. The rest is split into T5 and T8 on separate files, one tier up because Standard failed at its highest effort.
- 2026-12-26 — Choice: T5, `selection.js`: `matchesCheckout` takes a `detached` option that skips the branch; other callers are unchanged.
- 2026-12-26 — Choice: T5, `sessions.js`: malformed `wheelchair_` names are dropped, not shown as the program's own tools.
- 2026-12-26 — Choice: T5, tests: the comparison variants keep their "sandbox" names though they now run on the shell profiles.
- 2026-12-26: `selection.configured` drops `members`, which two test helpers still read. The lead gave `group()` in `test-support/native-planning.js` to T5. The sub-lead fixed `test-support/smoke/native-provider-thread-live.js`, which no running task owns: its refusal check now uses a list that differs from the saved group. The grouped live runs wait until T5 and T8 are both merged.
- 2026-12-26 — T8 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable): commit 26589509c. Re-run by the sub-lead: `app-native-pilot.test.js` 34/34, and the live script's syntax check. It covers C4 with a scripted program and a real service restart. The live script has not been run yet.
- 2026-12-26 — Choice: T8, tests: both cases use an enrolled lead with a scripted program; the restarted command waits on a file and exits 17.
- 2026-12-26 — Choice: T8, live script: the chosen provider runs the worker and verifier, Codex the lead and coordinator, unless the all-roles option is set. The old sandbox and worker switches are gone, and any permission request under bypass fails the run.
- 2026-12-26 — Choice: T8, live script: worker and verifier each leave a test proof in their own temporary folder, checked with the shell journal and the image bytes the verifier received.
- 2026-12-26 — T5 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable): commit b8bc92646. Standalone builds, a replacement worker, a keyed script and a lead's first document all run through the sessions' own tools and shells, with scripted programs on a real hub and machine service.
- 2026-12-26 — Choice: T5, tests: the machine's status hides `comparison_launch` only while the approval is pressed, which is what an older machine reports; everything after it is real.
- 2026-12-26 — Choice: T5, tests: the group build merges fast-forward with a different file per member, to catch a merge into the wrong one.
- 2026-12-26 — Choice: T5, tests: the keyed script checks its key by digest, and the first shell wait is shortened through `initialWaitMs`.
- 2026-12-26: At integration the sub-lead dropped the branch in `group()` that expected a configured machine to keep `members`. No caller used it.
- 2026-12-26: Under two full suites at once, `machine/test/service.test.js` and one test in `app-thread-header-menu.spec.js` failed for the workers and passed on isolated reruns. The full run on the verified commit decides them.
- 2026-12-26 — T7 accepted (band: bigger-scout, read by the sub-lead because helper agents are unavailable): commit 08a01098b. The merge tool was unavailable, so the same tip was merged by branch name. The sub-lead compared every guide `Source:` reference with the comparison commit and changed one word in `machine/API.md`.
- 2026-12-26 — Choice: T7, `machine/API.md`: the direct sandbox option stays documented as an older profile, because the direct flags still support it.
- 2026-12-26 — Choice: T7, `docs/guide/README.md`: the existing command question was indexed instead of adding a second one.
- 2026-12-26 — Choice: T7, guide `Source:` lines: citations already unrelated to their claim at the comparison commit were re-found by text or removed.
