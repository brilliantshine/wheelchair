---
slug: terminal-free-gaps
status: ready-for-review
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

## Spec

Line numbers are at `a5bae8710`. "Native" means an agent without a terminal. "The shell" means
`wheelchair_shell` and `wheelchair_shell_wait`. "Bypass" is `permission_mode: 'bypass'` with Codex
unrestricted, which is what every ordinary hub start sends (`viewer/app/sessions.js:1058-1059`).

### Behaviour

Everything here applies only to projects enrolled in `native_runtime`. With no `native_runtime`,
launches, arguments, files and refusals are unchanged.

1. **Groups.** A thread on any registered multi-repo group whose primary repository is enrolled runs
   its lead, planning and build sub-leads, workers, verifiers, reviewers, researchers, mappers and
   designers natively. Nothing in `machine.json` lists the group. A launch is refused when the
   group's members, order, paths or checkouts differ from those saved on the session, or a child's
   group differs from its live parent's. Base branches are not compared. A stopped group lead
   restarts in its saved workspace when every member checkout still matches.
2. **Builds.** Comparison builds, standalone planned builds, small-fix verifiers and steps-only
   verifiers start natively on every selected provider, on Linux with or without bubblewrap, macOS
   and WSL. A child of a standalone build must carry its live parent's exact build (the hub already
   attaches it, `viewer/app/sessions.js:5042`), run in its own created checkout, and carry no
   comparison report. A child with no build follows today's unguarded rules, groups included.
3. **Commands.** In a bypass session every ordinary role has the shell: lead, planning and build
   sub-lead, worker, verifier, reviewer, researcher, mapper and designer. The exception is a role
   whose terminal has no command line, today only a Pi reviewer (`connectors/pi/machine.js:213-223`).
   It runs in the session's own checkout, or the workspace root for a group. Each command rechecks
   that the session is live and unarchived, has the same owner, and is in its recorded checkout,
   every member checkout for a group. Leads, build sub-leads and workers must also be on their
   recorded branch. A verifier or planning drafter is detached at a pinned commit; its commands run
   wherever its HEAD is, and when HEAD differs from the pinned commit the result shows both.
4. **Files.** Codex edits with its own tools. In shell sessions Claude, Kimi, Antigravity and Pi also
   get `wheelchair_file`:
   - `read {path, page}`: numbered lines, at most 32 KiB a page;
   - `replace {path, old, new}`: `old` must occur exactly once, in a file of at most 2 MiB;
   - `write {path, text}`: at most 120 KiB, creating parent folders.

   Paths resolve inside the checkout after following symlinks. Writes are atomic and keep the file
   mode. A refusal changes nothing and says why. Reviewers, researchers, verifiers and planning
   drafters get `read` only; their role rules forbid edits. Commits go through `wc.js git commit` in
   the shell. Shell sessions are not offered `wheelchair_edit` or `wheelchair_check`.
   `wheelchair_snapshot`, `wheelchair_document` and every reporting tool stay.
5. **Project tools.** Workers and verifiers get the project-tools, screen and Windows tools that
   leads have; researchers get project tools. These are the roles in `TOOL_ROLES`
   (`machine/lib/project-mcp.js:9`). A keyed folder tool may run to its own time limit plus 20
   seconds before the call is reported as unconfirmed, instead of a flat 60 seconds
   (`machine/lib/native/tools.js`, `ioLong`).
6. **Project servers.** Native Claude, Codex and Antigravity sessions in `TOOL_ROLES` load the
   `.mcp.json` servers and folder servers their terminal loads, with the same skips and warnings.
   Kimi and Pi load none, as in a terminal. In bypass, calls to a declared server are approved by its
   exact name. In any other mode the servers are not loaded and the session is told. A server that
   fails does not stop the agent; the existing project-tools warning names it.
7. **Web.** Native Claude also gets Claude's own `WebSearch` and `WebFetch`, in bypass sessions of
   roles that have the shell.
8. **Instructions.** Every native session gets a "Commands and tools in this session" section, built
   from the same grant that registers its tools. It names the tools, says whether there is a command
   line and in which folder, says that `wc.js` and `card.js` work only inside `wheelchair_shell`, or
   which tool replaces each when there is no shell, and lists project servers loaded or skipped with
   the reason. It replaces the Antigravity-only steering text.
9. **Long commands.** A command's waits never end the turn's tool access. The ACP connector drops
   finished calls from its 128-entry map (`connectors/native-acp.js:112`), and the runner's own call
   cap releases settled calls. Existing shell limits stay: 4 commands at once, 16 kept, the last
   32 KiB of output, no overall time limit, SIGTERM then SIGKILL after 3 seconds at turn end, stop
   or archive.

### Boundaries

- No session gets access its terminal lacks. Sandboxed Codex and `auto` sessions keep today's access.
  The assistant, project leads and project-lead helpers keep today's scoped tools and stay refused in
  groups.
- The session token is never in a provider CLI's environment, arguments or config file. Shell output
  keeps replacing it with `[redacted]`.
- No key value or server entry appears in process arguments. Claude's native server config moves from
  argv to a mode-600 file.
- Secondary repositories' own tools and the Windows bridge stay unavailable in groups, as in terminals.
- `members`, `coordinator_shell_projects` and `sandbox` in an existing `native_runtime` are still
  accepted and type-checked. The first two are no longer consulted. `sandbox` applies only to
  sessions without the shell. A read-only configuration still blocks the shell and every write.
- Other flags keep their meaning. Enrolling a project after this round means adding its path to
  `projects` and restarting the machine service, on a machine where `children`, `planning`, `builds`,
  `worker_writes`, `build_merges`, `special`, `documents: "@thread"` and the needed
  `additional_clis` are already set.

### Edge cases

- **Machine service restart during a command:** the session keeps its tools; the next command is
  rechecked against the restarted service.
- **Killed session:** its commands are stopped and its server config file is removed, at stop or at
  the next service start.
- **Two threads on one group:** each is checked against its own workspace.
- **Session started before the update:** it keeps its saved tools and its binding stays valid until it
  is restarted. No field is added to `build.binding()` for existing sessions. New shell sessions do
  not set `native_edit_base`, which only `wheelchair_edit` and the binding of sessions that have it
  read (`machine/lib/native/edit.js:33`, `machine/lib/native/build.js:18`).
- **Comparison evidence:** a worker result is still accepted only for its live worker, task,
  acceptance, commit ancestry and committed report; a verifier's report stays bound to its pinned
  revision.

### Non-goals

What happens when an agent cannot start, version messages, plan-assignment messages, Kimi mid-turn
reports, the default switch, moving running threads, provider helper agents, user-level MCP servers
beyond what a provider loads by itself, deleting `check.js` and `edit.js`.

### Owners

| Rule | Owner | Callers |
|---|---|---|
| Same group | `machine/lib/native/selection.js` `sameRepositories` | `groupBinding` |
| May this session use this group | `selection.js` new `groupBinding(options, session, parent)` | `select`, `canCheck`, `stoppedLeadRestart`, `documents.workspace`, `edit.authorize`, `shell` |
| Who gets the shell | `selection.js` new `commandAccess(options, session)` | `select`, `preflight`, `shell.eligible`, `tools.available`, `lead.js` profile choice |
| A role has no command line in a terminal | `connectors/pi/machine.js`, as an adapter answer | `commandAccess` |
| Running, checking and cancelling commands | `machine/lib/native/shell.js` | `tools.js` |
| Working-tree reads and edits | new `machine/lib/native/files.js` | `tools.js` |
| Tools per profile and their description | `machine/lib/native/tools.js` `available`, new `describeSession` | `lead.js` |
| Preparing project, folder and keyed servers | new `machine/lib/project-tools-launch.js` | `service.js` `prepareLaunch`, `lead.js` |
| Formatting servers for one CLI | that connector's `native.js` | runner |

`groupBinding` checks the saved record only: the primary is enrolled and is the project folder; the
aliases, paths and order match; each member checkout is `<workspace>/<alias>`; a child's group equals
its parent's. Callers keep the asynchronous Git checkout check. `commandAccess` needs only role, CLI,
modes, project, group and build fields, so admission can call it before a runner exists. Guarded
worker and verifier admission accepts `commandAccess` or `canCheck`, and `standalone` beside
`comparison`; `canCoordinate` accepts `standalone`. Standalone builds merge and start their helpers
with `wc.js` in the shell. `project-tools-launch.js` returns
`{servers: [{name, entry, folder?, windows?}], warnings, loaded}` with no key values, and terminal
launches must be byte-identical before and after it is extracted.

### Tasks

| # | Objective | Files | After |
|---|---|---|---|
| T1 | `groupBinding`, `commandAccess`, standalone and group admission, stopped group lead restart | `machine/lib/native/{selection,documents,edit}.js`, `connectors/pi/machine.js`; `machine/test/{native-providers,multi-repo-workspace}.test.js` | none |
| T2 | Shell for all ordinary roles and groups, `wheelchair_file`, tool profiles, tool time limit, runner call cap, `describeSession` | `machine/lib/native/{shell,files,tools,lead,runner}.js`; `machine/test/{native-runner,comparison-launch}.test.js` | T1 |
| T3 | Extract tool preparation from `prepareLaunch` | `machine/service.js` (`prepareLaunch` only), `machine/lib/project-tools-launch.js`; `machine/test/{folder-tools-launch,project-tools-service}.test.js` | none |
| T4 | Format and approve servers for Claude, Codex and Antigravity, Claude web tools, finished ACP calls. First confirm that Antigravity's ACP mode takes the servers and what its permission requests name, and that Codex `thread/start` and `thread/resume` accept the overrides | `connectors/{claude,codex,agy}/native.js`, `connectors/native-acp.js`; `machine/test/project-mcp{,-codex,-agy}.test.js` | none |
| T5 | Wire T3 and T4 into native launch, config file cleanup, routers, API and guide | `machine/lib/native/{lead,runner}.js`, `machine/service.js` (stop and startup), `machine/{AGENTS,API}.md`, `connectors/README.md`, `docs/guide/`; `machine/test/{native-runner,key-redact}.test.js` | T1 to T4 |

If T4 finds that Antigravity cannot take project servers over ACP, the worker reports it and the lead
asks Collin; it is not worked around.

### Validation

```bash
node --test machine/test/native-providers.test.js machine/test/multi-repo-workspace.test.js
node --test machine/test/native-runner.test.js machine/test/comparison-launch.test.js
node --test machine/test/folder-tools-launch.test.js machine/test/project-tools-service.test.js
node --test machine/test/project-mcp.test.js machine/test/project-mcp-codex.test.js machine/test/project-mcp-agy.test.js
node --test machine/test/native-runner.test.js machine/test/key-redact.test.js
```

These must fail on today's code:

1. With no `members`, a lead, worker and verifier on a two-repository group are selected and a
   document write succeeds.
2. A Claude sub-lead, worker and verifier with a `standalone` build are selected without bubblewrap.
3. The worker and verifier profiles include project tools, and a native Claude launch loads a server
   from `.mcp.json`.

Also cover:

4. Refused: a child whose group has one different member path; a standalone child with another build,
   a stopped parent or a comparison report.
5. No shell: `auto`, sandboxed Codex, a read-only configuration, a Pi reviewer, the assistant, a
   project lead and its helper. Shell: every other ordinary role, once per provider kind (Codex,
   Claude, ACP, Pi).
6. A verifier at another commit runs commands and sees both commits. A worker on another branch is
   refused.
7. More than 128 finished ACP calls in one prompt still allow the next, with a fake provider and no
   real waiting.
8. The token and key values are absent from the CLI environment, arguments and server config, and
   redacted in shell output. The config file is mode 600 and gone after stop.
9. `replace` with zero or two matches, and a path or symlink leading outside the checkout, change
   nothing.
10. A session without the shell is told which tool replaces `wc.js`, and every tool named in the
    section is one that profile has.
11. With no `native_runtime`, terminal launch arguments equal the saved fixtures.
12. A session record saved before this change keeps a valid binding.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | On each provider available, a real worker in an enrolled scratch project edits a file, runs a test, commits and reports | planning |
| C2 | A real native Claude agent calls a server from a scratch project's `.mcp.json`, and searches the web | planning |
| C3 | A real worker and verifier run on macOS. Not possible from hearth; if no Mac is reachable, say so on the Done card | planning |

## Review Rounds

### Round 1 — 2026-12-26

**Input:** `962379249e5e7624c7848191cfcce3d7e7a2ecb3`. **State:** reserved

**Changed since Round 0:** n/a (initial whole-Spec review)

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

Verdicts are recorded. The Spec fixes are written after the pending decision below.

| # | Lane | Reported | Finding | Lead verdict | Resolution |
|---|------|----------|---------|--------------|------------|
| F1 | both | blocking | `wheelchair_file` already posts a file card, so the new file tool needs another name | upheld | |
| F2 | intent | major | Workers, verifiers, designers and reviewers off Codex cannot open an image their role rules require | upheld | |
| F3 | both | major, blocking | Keyed `.mcp.json` servers get their keys through the CLI environment in terminals; the Spec forbids that and names no other way | upheld | Moved to round 3 (D14) |
| F4 | both | major | Native launches skip the Windows preparation, environment and prompt lines, and the shared preparation contract leaves out provider filtering, the group's primary folder and readiness | upheld | Moved to round 3 (D14) |
| F5 | both | major, blocking | A standalone build has no stated profile, launch text, result route or merge route; today's text points at comparison-only tools | upheld | |
| F6 | intent | major | Web access on Kimi and Antigravity, and skills on Claude and Pi, are lost without the plan saying so | upheld | |
| F7 | both | major | Validation proves selection, not a standalone or group build working end to end, and has no WSL row | upheld | |
| F8 | both | minor, major | Existing launch text, delayed initialization and Antigravity recovery would contradict the new instructions section | upheld | |
| F9 | intent | minor | A Pi reviewer also loses search | upheld | |
| F10 | intent | minor | The private-tools server that terminals add on Linux is not named | upheld | Moved to round 3 (D14) |
| F11 | mechanics | blocking | The machine's git route refuses researchers before shell authorization runs (`machine/service.js:7485-7488`), and no task owns it | upheld | |
| F12 | mechanics | blocking | Runner profiles for shell workers, verifiers and standalone builders are undefined, including final-report capture | upheld | |
| F13 | mechanics | blocking | Group admission does not say which roles share the starter's checkout and which have their own | upheld | |
| F14 | mechanics | blocking | `commandAccess` has no defined input that preflight, selection, registration and execution all have | upheld | |
| F15 | mechanics | blocking | Runtime authorization for children without a build binding is undefined | upheld | |
| F16 | mechanics | major | The pinned commit of small-fix, steps-only and standalone verifiers is not recorded anywhere | upheld | |
| F17 | mechanics | major | File tool limits ignore the 128 KiB request cap and the refusal of empty strings | upheld | |
| F18 | mechanics | major | The machine refuses keyed tool runs from native workers and researchers | upheld | |
| F19 | mechanics | major | The keyed-tool time limit is set in several places | upheld | |
| F20 | mechanics | major | Approval by server name leaves name collisions, provider-visible names and resume open | upheld | Moved to round 3 (D14) |
| F21 | mechanics | major | The 4,096 cap that fills up is in `tools.create` and spans turns | upheld | |
| F22 | mechanics | major | A `sandbox` path in a Mac's config stops the service before it can be ignored | upheld | |
| F23 | mechanics | major | Nobody owns the private server config file across resume, stop and service restart | upheld | Moved to round 3 (D14) |
| F24 | mechanics | minor | Pi's adapter answer needs its connector contract and router in T1 | upheld | |

**Decision (round 1):** moved, D14 (card 596927b6-2500-fe75-5fd2-b54a5aa13b48).

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
