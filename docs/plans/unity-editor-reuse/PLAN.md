---
slug: unity-editor-reuse
status: verifying
created: 2026-12-24
---

# Reuse the open Unity editor

**Idea:** [Reuse the open Unity editor](IDEA.md)

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough planning | Cover startup and session endings. | user |
| 2 | Confirmed reuse for the same copy only | Different copies may contain different work. | user |
| 3 | Keep Unity open after the launching session ends | Let another agent reuse the same copy. | user |
| 4 | Ask Wheelchair-launched Unity to quit normally before retiring its copy | Pause for save prompts and preserve open copies. | user |
| 5 | Track editors by project copy and verify process identity on restart | Session cleanup and the orphan sweep otherwise terminate tracked apps. | defaulted |
| 6 | Serialize launches and check the Windows project path before waiting for MCP | Empty results during startup cannot prove absence. Temporary copies quit at retirement. | defaulted |
| 7 | Ask Unity to quit and sync before merging a worker copy | Edits saved after merge might otherwise be stranded. | user |
| 8 | Gate worker completion before reporting the final commit and recheck before merge | The existing sub-lead merges before stopping the worker (protocol/app/sub-lead.md:265–268). | defaulted |
| 9 | Use process checks independently of MCP | MAP's unchecked provider timing, server internals and package behavior are unnecessary for launch decisions. Limit feature to WSL Windows copies. Live Windows behavior needs a build check. | defaulted |
| 10 | Use one worker preparation receipt checked at merge | Avoid an extra sub-lead preparation operation. | review-round-1 |
| 11 | Prefer connected tests and wait through normal startup | Existing stop-all instructions and five-minute warnings undermine reuse. | review-round-1 |
| 12 | Delegate restricted editor operations to the authorized starter for the specific worker copy | Keep the existing sandbox boundary. | review-round-2 |
| 13 | Use current copy for required batch tests and centralize editor rules | Avoid duplicate imports and conflicting prompts. | review-round-2 |
| 14 | Restrict handoff to workers, bound waits and check batch permission before quit | Verifiers cannot message starters and blocked tests should leave Unity open. | review-round-3 |

## Spec

```mermaid
flowchart TD
  A[Check the exact project copy] --> B{Editor state}
  B -->|Absent and authorized| C[Launch once]
  C --> D[Wait for connection]
  B -->|Starting| D
  B -->|Connected| E[Verify copy and reuse]
  D -->|Connected| E
  D -->|Still disconnected at ten minutes| F[Ask for help or report blocked]
  E -->|Session ends on reusable copy| G[Leave open]
  G --> A
  E -->|Worker merge or retirement| H[Request normal quit for owned editor]
  H -->|Still open| I[Pause and preserve files]
  H -->|Exit confirmed| J[Sync persistent changes and check before proceeding]
```


### Owners

- machine/lib/win.js owns the copy lifetime, launch serialization, retirement and final sync. machine/service.js calls it for session, archive and Git operations.
- machine/lib/win-apps.js owns durable editor records, process observation and normal quit. New machine/lib/win-unity.js owns Windows process discovery, project path matching and Unity executable resolution for the bridge and service.
- machine/lib/win-args.js and viewer/app/wc.js expose the bridge command. machine/lib/win-prompt.js supplies instructions. protocol/app/worker.md and sub-lead.md own handoff rules, verifier.md covers temporary checks.

### Find the right editor

For Unity-enabled WSL copies expose wc.js win editor with status-only --status and normal quit --close. Derive the path from authenticated session context. Preserve sandbox launch and control restrictions. Serialize discovery, launch, sync and retirement per copy including concurrent agents. Wait for copy preparation and successful reconciliation. Match Unity.exe by parsed -projectPath using Windows case and separator normalization and exact directory equality. Check persisted PID and creation time against live processes. Reuse matching external editors without claiming ownership. Fail closed on ambiguous matches, inaccessible identity or failed scans. Never infer exit from a missing MCP connection.

When absent, launch the project version once using the existing Windows launcher with the exact copy path. Persist launch intent before spawning and reconcile interrupted starts before retry. Return starting, open, absent or blocked with actionable reason and copy path. Route existing direct interactive Unity starts for this copy through the same guard. Preserve batch jobs and unrelated apps.

Tell agents to check first, wait for a starting editor, list connected editors, select and verify the exact copy before other Unity calls. Poll with backoff. If still disconnected at ten minutes, workers ask their starter for help and pause. Verifiers return COULD NOT TRY with the observed state. Other roles report the delay and stop polling. Never relaunch on timeout. Keep Unity open between tasks.

Inject shared rules from win-prompt.js for WSL Unity projects detected by ProjectSettings/ProjectVersion.txt or loaded Unity tool. Only require MCP selection when that tool is loaded. Replace the blanket stop-all and initial launch instructions in worker.md and verifier.md with a Unity exception referring to the injected instructions and role-specific handoff. Prefer connected tests when supported. Before requesting quit for batch, check execution permission. Restricted agents report the blocked test and leave Unity open. For authorized mandatory batch-only tests coordinate normal quit on the current copy and wait for confirmed exit before running the batch.

Sandboxed verifiers report COULD NOT TRY with the reason if launch or control is needed. Only sandboxed workers use this handoff after status checks. For launch or normal quit send their starter the session name and reason. Add wc.js win editor --for-worker <session> for launch or --close only. The service requires an unsandboxed authorized starter, derives the direct worker from the authenticated caller’s live children in this thread, resolves its registered copy server-side and rejects arbitrary paths, stale or unrelated sessions. Apply the same copy guard. A restricted worker preparing an open editor gets needs-owner-close without controlling the editor. After the starter reports exit the worker retries --prepare-merge itself, including sync and dirty checks. If the starter lacks permission or Unity remains open, block and surface the reason. Never delegate preparation or grant new sandbox controls.

Update docs/guide Windows apps page and README index. Check rendered instructions together for consistent launch and stop rules.

### Lifetime and cleanup

For reusable copies exempt only verified copy-owned editors from session termination, dead-pane sweeps, restart kills and wrapper kill-on-close. Recheck identity after service restart. Scope status, windows and screenshots to this copy and apply normal quit to explicit editor stop. Keep ordinary app isolation. Record launch, reuse, quit request, observed exit and reason separately. Explain in the guide that reusable editors survive session end and receive a normal quit request before worker merge or copy retirement. Historical context for this plan only: previously session stop, dead-pane cleanup, orphan sweep and startup recovery could kill tracked editors. Stop returned requested IDs before observed close, external launches were untracked and the earlier incidents lack correlated exit evidence.

Move all retirement checks ahead of destructive worktree operations in machine/service.js, including callers currently notifying the bridge after deletion. Before archive, temporary planning or verification cleanup, and worktree removal, block new launches and ask only the matching owned editor to quit normally via CloseMainWindow. Wait for editor PID and creation time to disappear independently of helpers. On save prompt, external editor, missing window, timeout or uncertainty preserve the copy and checkout, report why and allow retry without repeated prompts. Never force quit. After exit perform existing final sync for persistent copies before deleting either side. Preserve conflict handling and block on failure. Retain disposable copy isolation.

### Worker handoff

Before a worker reports completion for a separate copy, run the same quit gate and reconcile saved files while its checkout exists. Inspect changes, commit only in-scope edits and rerun affected checks. Escalate unexpected edits. Expose authenticated wc.js win editor --prepare-merge for the worker’s own separate checkout. Run it before the final report after committing and checking edits. If quit or sync produced edits return dirty and repeat the edit/check cycle. On clean success persist a machine-owned ready record keyed by thread, copy, worker branch and full HEAD, return these fields to the worker for its result. Invalidate on launch, new sync changes or tip change. The sub-lead uses the reported branch and tip with the existing merge command, with no extra preparation call. Resolve registered worker refs to their actual tip and require the matching ready record only for Unity-used worker copies. At the machine Git merge entry point verify the worker belongs to this thread, recheck editor absence, sync state, clean checkout and unchanged tip under the copy lock through merge. Block on new edits or relaunch and return to the worker for reconciliation and rechecking. Preserve ordinary branch merges and existing post-merge removal checks.

### Validation

Extend machine/test/win-launch.test.js for startup guidance and sandbox behavior, win-args.test.js for flags, win-service.test.js for concurrent launch, different copies, session stop, restart, save prompts, external editors, failed scans and sync ordering. Exercise worker merge refusal and retry at the existing machine Git test boundary. Test role-specific timeout, missing MCP tool, and blocked batch without quit. Test restricted preparation, starter close and worker retry plus cross-thread, unrelated and sandboxed starter refusal. Check a ten-minute status update without relaunch. Race direct interactive win start against win editor through the bridge and assert one launch plus unchanged batch behavior. Exercise archive and temporary cleanup through service entry points with a blocked save dialog, both directories retained, retry after exit and final saved persistent contents reconciled before deletion. Extend viewer/test/wc-win.test.js for CLI forwarding. Run targeted commands from repository root.

```sh
node --test machine/test/win-launch.test.js machine/test/win-args.test.js machine/test/win-service.test.js
npm --prefix viewer test -- test/wc-win.test.js
```

## Deferred

## Accepted Risks

## Check Once Built

On a disposable Windows Unity project check slow startup, two sessions sharing one editor, service restart, saved and dirty scene quit, cancellation and a saved worker edit reaching the merge. Record missing live coverage explicitly.

## Review Rounds

### Round 1 — 2026-12-24

**Input:** unity-editor-reuse v1
**Outcome:** unclean
**Changed since initial draft:** whole Spec in scope.
**Lanes:** intent and mechanics

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| mechanics | blocking | Viewer test path | upheld | Use viewer-relative path |
| mechanics | major | Missing preparation interface | upheld | Worker ready record and merge check |
| mechanics | minor | Direct launch race | upheld | Cover both paths and batch |
| mechanics | minor | Late cleanup | upheld | Move checks before deletion and test retry |
| mechanics | minor | Guide and role drift | upheld | Update guide and check assembled instructions |
| intent | major | Blanket stop and batch instructions | upheld | Explicit exception and isolated batch fallback |
| intent | minor | Closure evidence | upheld | Guide explains old triggers and limits |
| intent | minor | Duplicate launch commands | declined | Existing direct callers need compatibility while the editor operation derives the version and path from context |
| intent | minor | Slow startup | upheld | Measure lack of progress beyond normal startup |
| intent | minor | Duplicate preparation | upheld | Sub-lead consumes worker result |

### Round 2 — 2026-12-24

**Input:** unity-editor-reuse v2
**Outcome:** unclean
**Changed since Round 1:** Against 159dbd4ff, review startup wait and batch guidance, cleanup order and history, worker preparation and merge checks, guide and validation changes only.
**Lanes:** intent and mechanics

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| mechanics | major | Restricted worker cannot quit | upheld | Exact-copy starter request and worker retry |
| intent | minor | Unspecified disposable checkout | upheld | Run required batch on current copy after quit |
| intent | minor | Undefined progress | upheld | Elapsed update only |
| intent | minor | History in guide | upheld | Keep old behavior in plan |
| intent | minor | Repeated role instructions | upheld | One injected rule with role exceptions |

### Round 3 — 2026-12-24

**Input:** unity-editor-reuse v3
**Outcome:** clean
**Changed since Round 2:** Against 81e1a562d review restricted starter handoff and retry, shared instructions, batch, startup status, guide and associated tests only.
**Lanes:** intent and mechanics

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| mechanics | minor | Blocked batch closes editor | upheld | Check permission first |
| intent | minor | Verifier cannot delegate | upheld | Worker-only handoff and verifier blocked report |
| intent | minor | Unlimited wait | upheld | Stop polling at ten minutes and report |
| intent | minor | Missing prompt without loaded tool | upheld | Detect Unity project independently |

## Prior Work

None. Nothing in the Spec exists at the approved commit.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session | Validation | Status |
|---|-----------|--------------------|------|---------|------------|--------|
| T1 | tricky: Find, launch and normally quit the exact Unity editor and keep durable records | machine/lib/win-unity.js, win-apps.js, test/win-apps.test.js, test/fixtures/win/powershell.exe | standard, gpt-6.1-terra | wc-4837bb2a19bd-worker-4 | win-apps tests | done |
| T2 | tricky: Editor command, per-copy launch guard, starter handoff and session lifetime | machine/lib/win.js, win-args.js, viewer/app/wc.js, win-args, win-service, win, wc-win tests | standard at high effort, gpt-6.1-terra | wc-4837bb2a19bd-worker-7 | win-args, win-service, win, wc-win tests | done |
| T3 | tricky: Quit and sync gate before every copy or checkout removal | machine/service.js, archive-confirmed.js, comparison-cleanup.js, planning.js, win.js and their tests | standard at xhigh effort, gpt-6.1-terra | wc-4837bb2a19bd-worker-10 | win-service, archive, planning and cleanup tests | done |
| T4 | tricky: Worker merge preparation record and merge check | machine/lib/win.js, win-args.js, service.js git merge, native/integration.js and their tests | standard at high effort, gpt-6.1-terra | wc-4837bb2a19bd-worker-12 | win-service, service and native integration tests | done |
| T5 | Shared Unity instructions, role rules and guide | machine/lib/win-prompt.js, prompt call in service.js, win-launch test, protocol/app worker, verifier and sub-lead, docs/guide, README index | standard, gpt-6.1-terra | wc-4837bb2a19bd-worker-3 | win-launch tests | done |
| T6 | Live scenarios on a disposable Windows Unity project | machine/test/windows-live.js, windows-live.sh, test/fixtures/unity-min | heavy, gpt-6.2-sol | wc-4837bb2a19bd-worker-16 | windows-live.sh run by the sub-lead | done |
| R1 | Bring the two connector tests in line with the reusable editor | machine/test/connectors-char.test.js | standard, gpt-6.1-terra | wc-4837bb2a19bd-worker-17 | connectors-char, win-launch, win-service tests | done |

## Log

- 2026-12-24 — Decomposed: T1 and T5 run together, then T2, T3, T4 and T6 in sequence because they share win.js and service.js.
- 2026-12-24 — Check Once Built owner: sub-lead, on the integrated build with T6's live script, a disposable project and an isolated service.
- 2026-12-24 — T5 attempt 1 (e2433926b) sent back, same tier, corrected brief: conflicting sandboxed batch rule, batch command lost, missing prepare results, choices not reported. Tests passed (3 and 8).
- 2026-12-24 — T5 accepted (band: scout): attempt 2, 74c059e0e; win-launch 4 and win-service 8 tests pass on my rerun. I then changed one verifier phrase and one shifted guide citation.
- 2026-12-24 — To do after T4: replace the reusable-editor guide citations with the lines that implement the behaviour.
- 2026-12-24 — Done: that guide entry cites the implementing lines, and other guide citations shifted by this build are corrected.
- 2026-12-24 — Choice: T5, win-prompt.js: keep MCP server argument detection beside explicit Unity tool metadata.
- 2026-12-24 — Choice: T5, service.js: ProjectVersion.txt presence marks a Unity project even when its version cannot be parsed.
- 2026-12-24 — Choice: T5, win-prompt.js: placeholders stand in for an unknown copy path or editor path.
- 2026-12-24 — Choice: T5, win-prompt.js: other sandboxed roles report a blocked launch and a blocked batch test.
- 2026-12-24 — Choice: T5, win-prompt.js: a long first import uses win start with the same batch arguments.
- 2026-12-24 — Choice: T5, win-launch test: checks only each role file's Windows paragraph against the injected text.
- 2026-12-24 — Choice: T5, sub-lead.md: the starter handoff text covers sandboxed direct workers only (found in the diff, not reported).
- 2026-12-24 — T1 attempt 1 (0f780a67c): my read found editor scan failures blocking ordinary app cleanup and launch, helper exits treated as errors, and quit requests saved after asking. 42 tests passed. Going back with a corrected brief, same tier.
- 2026-12-24 — T1 accepted (band: self): attempt 2, a115356b8; 46 tests pass on my rerun.
- 2026-12-24 — Choice: T1, win-unity.js: the undocumented -projectPath=x spelling is not recognised.
- 2026-12-24 — Choice: T1, win-apps.js: a claim file handshake tells a live launcher from a dead one; only recorded PID evidence gives ownership.
- 2026-12-24 — Choice: T1, win-apps.js: an unresolved launch reports the matching editor it found without claiming it.
- 2026-12-24 — Choice: T1, win-apps.js: stopping an editor by id asks it to quit; stop-all and session cleanup leave it open.
- 2026-12-24 — Choice: T1, win-apps.js: a repeated quit returns outstanding instead of prompting again.
- 2026-12-24 — T2 attempt 1 (66f78969e) sent back, same tier, corrected brief: a run held the copy lock throughout, external editors could be asked to quit, stop-all closed the shared editor, and archive could skip its final sync. Tests passed (52 and 14).
- 2026-12-24 — Choice: sub-lead, win stop: without an id it leaves the shared editor open; closing it takes the editor's id or win editor --close.
- 2026-12-24 — T2 attempt 2 (5a437e3e8) stopped at its fails-twice guardrail: 53 of 54 passed. My read accepts the code corrections; the failing archive test omits the used mark. Escalated one step, medium to high effort, same model, with a narrower brief for the remaining tests.
- 2026-12-24 — T2 accepted (band: self): attempt 3, 1723db1e9; 63 machine and 14 CLI tests pass on my rerun.
- 2026-12-24 — Choice: T2, win.js: an external editor is recorded for its copy as not owned, so status, windows and screenshots include it.
- 2026-12-24 — Choice: T2, win.js: an external editor's waiting time counts from its first recorded reuse.
- 2026-12-24 — Choice: T2, win.js: callers already holding the copy lock use syncLocked.
- 2026-12-24 — Choice: T2, win-apps.js: a sandboxed stop ends its ordinary apps, leaves the editor open and refuses the editor's id.
- 2026-12-24 — Choice: T2, win-apps.js: window, screenshot and stop requests reuse the state already scanned.
- 2026-12-24 — Choice: T2, win-apps.js: one helper words every blocked quit.
- 2026-12-24 — T3 attempt 1 (4d1b2a7f5) reported blocked with an audit and no production changes. The brief left the gate's shape open. Rewritten with a settled design and escalated one step, medium to high effort, same model.
- 2026-12-24 — Choice: sub-lead, retirement: one method wraps each caller's removal under the copy lock; it waits 10 seconds after asking Unity to quit, and later retries only look for the exit.
- 2026-12-24 — T3 attempt 2 (286d01d2e) stopped at its fails-twice guardrail: one failure, ordinary worker copies synced on merge cleanup. My read also found that a retry could remove a held verifier checkout, a copy could be deleted under a running app, and refusals gave the wrong advice. Escalated one step, high to xhigh effort, same model.
- 2026-12-24 — T3 accepted (band: self): attempt 3, 890116943; 300 tests pass on my rerun across the bridge, archive, planning, cleanup and service suites.
- 2026-12-24 — Choice: T3, win.js: overlapping cleanups of one copy take turns, and each still does its own removal.
- 2026-12-24 — Choice: T3, win.js: a failed last sync keeps a Unity checkout; ordinary copies keep their earlier rules.
- 2026-12-24 — Choice: T3, win.js and service.js: a checkout Git refuses to remove is reported with its copy but not retried as a Unity refusal.
- 2026-12-24 — Choice: T3, win.js: archive finishing and crash recovery use the same gate, even when the checkout is already gone.
- 2026-12-24 — Choice: T3, win.js: several editors on one copy are reported for closing by hand.
- 2026-12-24 — T4 attempt 1 (ecbfc6efc) stopped at its fails-twice guardrail on a test fixture that never set sandboxed mode. My read also found that a replacement worker could not prepare its merge (a gap in my brief), refusals erased valid records, and several required tests were missing. Escalated one step, medium to high effort, same model.
- 2026-12-24 — T4 accepted (band: self): attempt 2, e51956829; 393 tests pass on my rerun across the bridge, native, archive, service and CLI suites.
- 2026-12-24 — Choice: T4, win.js: the ready record holds thread, copy, branch and head.
- 2026-12-24 — Choice: T4, win.js: a merge naming several workers locks their copies in a fixed order.
- 2026-12-24 — Choice: T4, win.js: a sandboxed worker whose copy is open in an outside editor is sent to its starter.
- 2026-12-24 — T6 attempt 1 (99a4e9c94) sent back: safer cleanup only, none of the seven scenarios built, reported as incomplete. The brief left too much design open; it is now settled step by step. Escalated one step, medium to high effort, same model.
- 2026-12-24 — T6 attempt 2 (5e46d5933) sent back: again no scenario code, only a report. Two workers stopping the same way means the task was too big, so it is split: T6 keeps the foundation and two scenarios, T7 has the other five. Escalated one step, high to xhigh effort, same model.
- 2026-12-24 — T6 attempt 3 (edb44c150) works on real Unity 6000.5.0f1 after a one-line fix in a scratch copy: slow startup 18.7 s with one editor throughout, clean save and quit 3.4 s, saved object in the checkout. A probe confirmed that a dirty scene shows Unity's save prompt, that the editor and files are kept, and that cancelling leaves it usable. My probe's editor was closed normally.
- 2026-12-24 — T6 attempt 3 sent back: the scout and the live run found that the script cannot recognise or cancel the prompt, plus nine smaller faults and one regression. T7 (never started) is folded back into T6. Escalated one step: standard tier's effort is used up, so heavy tier.
- 2026-12-24 — T6 accepted (band: self): attempt 4, 08e802d6f, plus my fix 7f6668ea2 (a blocking Library copy left a dead service connection in the shared scenario). All seven live scenarios pass on Unity 6000.5.0f1.
- 2026-12-24 — Choice: T6, windows-live.js: several scenarios in one command run as separate processes, each with its own ids, service and copy.
- 2026-12-24 — Choice: T6, windows-live.js: the shared scenario uses the lead and a worker on the lead's checkout.
- 2026-12-24 — Choice: T6, windows-live.js: a local bare origin in the run folder lets the service create the worker's checkout.
- 2026-12-24 — Choice: T6, windows-live-scenarios.js: worker-merge first makes a marker commit, because merging an unchanged branch would not test the refusal.
- 2026-12-24 — Choice: T6, windows-live-scenarios.js: dirty-quit finally closes the editor through its window, because archive already stopped the session.
- 2026-12-24 — Choice: T6, win-unity.js: discovery also returns every matching editor's pid and creation time.
- 2026-12-24 — Not covered live: the MCP for Unity connection. The last step of the older classic check fails, on this build (no matching instance; it asks for the Stdio transport setting) and twice on the code before it (helper start timed out).
- 2026-12-24 — Verification attempt 1 passed (gemini-4-neon, a43bc91ea). The full run on it failed: two tests in connectors-char are ours. Remediation 1, task R1.
- 2026-12-24 — R1 accepted (band: scout): d4e364688; 16 and 43 tests pass on my rerun. The scout noted a stale counter in win.test.js, which I pointed at syncLocked and proved by breaking the rule.
- 2026-12-24 — Choice: R1, connectors-char.test.js: the launch guidance test checks the meaningful parts for a worker instead of one exact line; other roles stay covered by win-launch.
- 2026-12-24 — Verification attempt 2 passed (gemini-4-neon, a42448cb7), no gaps. Full run on a42448cb7: every failure also seen on e94871488 with the same test and error. No rare paths accepted.
