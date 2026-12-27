# Map: project and repository boundaries

> Terminal-free launch, tools and access paths were rechecked at worktree `67e9d155ef18c1473734953baa72fa16e867e0b7`; see [terminal-free-gaps MAP](../plans/terminal-free-gaps/MAP.md). This is a focused recheck, not a refresh of the other historical claims below.


> **Stale at `bad3e2f00de8e5b7c5e3e3d1babefcb2f81c825f`:** covered files changed since the checked commit. The single-repository assumptions below no longer describe current multi-repo projects; see [custom repo law MAP](../plans/custom-repo-law/MAP.md) for the rechecked settings and session-start paths. Other claims require rechecking.

Checked against: `6350ecf14d5b58e701cfa31144840ce57ad739b4` (origin/main). Files covered: `viewer/app/settings.js`, `viewer/app/state.js`, `viewer/app/routes.js`, `viewer/app/threads.js`, `viewer/app/sessions.js`, `viewer/app/wc.js`, `viewer/app/cards.js`, `viewer/app/pr-gate.js`, `viewer/app/auto-merge.js`, `viewer/app/documents.js`, `viewer/app/remote-plan.js`, `viewer/app/views.js`, `viewer/app/project-lead.js`, `viewer/app/project-lead-actions.js`, `viewer/app/peers.js`, `viewer/app/assistant-actions.js`, `viewer/app/handoff.js`, `viewer/app/handoff-import.js`, `viewer/pages/projects.js`, `viewer/pages/threads.js`, `viewer/pages/thread.js`, `machine/lib/projects.js`, `machine/lib/project-tools.js`, `machine/lib/project-keys.js`, `machine/lib/try.js`, `machine/lib/project-lead.js`, `machine/service.js`, `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `protocol/app/worker.md`, `protocol/app/verifier.md`, `protocol/app/project-lead.md`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`, `protocol/app/repo-law.md`.

```text
folder discovery or saved path -> project selection -> thread with one project path
  -> one repository worktree and branch -> plan and agent work
  -> one PR and done head -> check and optional merge
  -> archive or export -> import into a matching repository
```

## Selection and identity

Discovery scans folders for Git repositories and checks duplicates by path or origin (`machine/lib/projects.js:216`, `machine/lib/projects.js:221`, `machine/lib/projects.js:263`). The hub combines found, saved and previous paths, and saves `{name, path, machine}` entries (`viewer/app/routes.js:295`, `viewer/app/routes.js:312`, `viewer/app/routes.js:325`). Project identity is a machine and normalized path (`viewer/app/settings.js:465`, `viewer/app/state.js:48`); Projects selection uses the same pair (`viewer/pages/projects.js:31`, `viewer/pages/projects.js:53`, `viewer/pages/projects.js:111`). Thread creation validates one path and stores it as `project` with one machine; a stub inherits both (`viewer/app/threads.js:27`, `viewer/app/threads.js:76`, `viewer/app/threads.js:113`). Thread presentation uses that path and machine (`viewer/pages/thread.js:316`). Verification defaults, templates and lessons also use project paths, though their keys do not all include a machine (`viewer/app/settings.js:58`, `viewer/app/settings.js:161`, `viewer/app/settings.js:197`).

Project tools read one folder's GitHub origin and save `.mcp.json` through a temporary worktree and PR; without a GitHub origin the page is keys-only (`machine/lib/project-tools.js:45`, `machine/lib/project-tools.js:188`, `machine/lib/project-tools.js:255`). Key storage instead identifies the repository by its Git common directory (`machine/lib/project-keys.js:49`). Try state is keyed by the real folder and checks its Git common directory (`machine/lib/try.js:32`, `machine/lib/try.js:115`). These are different identity boundaries, not one shared project ID.

## Work and completion

A session start sends `thread.project` as `project_dir`; the machine creates a worktree in that repository under a per-repository queue, and the hub records one worktree, branch and default branch (`viewer/app/sessions.js:303`, `machine/service.js:675`, `machine/service.js:699`, `machine/service.js:738`, `viewer/app/sessions.js:470`). Mapper, designer, reviewer and sub-lead share the thread worktree; workers branch from it and verifiers check its branch (`viewer/app/sessions.js:826`). The CLI sends git operations to the machine; it uses the session's recorded worktree and rejects paths outside it (`viewer/app/wc.js:49`, `machine/service.js:1832`, `machine/service.js:1836`). Archive gathers the session-created worktrees, commits dirty work when possible and removes clean worktrees; a rebase is kept (`machine/service.js:1538`, `machine/service.js:1547`, `machine/service.js:1563`).

Plan discovery compares one worktree against one default branch; document reads use that worktree and slug, while remote reads send one project and default branch (`viewer/app/views.js:69`, `viewer/app/views.js:82`, `viewer/app/documents.js:13`, `viewer/app/remote-plan.js:14`). The PR gate checks a single card URL, head branch and base branch; the done contract has one PR URL and head, and auto-merge operates on that URL and head (`viewer/app/pr-gate.js:10`, `protocol/app/cards-lead.md:124`, `protocol/app/cards-lead.md:133`, `viewer/app/auto-merge.js:46`, `viewer/app/auto-merge.js:88`). Auto-merge separately handles a PR whose head is in a fork, which is not a multi-repository project model (`viewer/app/auto-merge.js:67`).

Export checks and pushes one thread branch and stores one GitHub repository, branch, head and stage; import inspects that branch in the selected project (`viewer/app/handoff.js:19`, `viewer/app/handoff.js:77`, `viewer/app/handoff.js:151`, `viewer/app/handoff.js:165`, `viewer/app/handoff-import.js:37`).

## Coordination and rules

Peer discovery requires the same machine and treats equal project paths as the same project; linked different-project leads get additional information, and all-project discovery has narrower detail (`viewer/app/peers.js:44`, `viewer/app/peers.js:49`, `viewer/app/peers.js:53`). Project leads are keyed by machine and path, and their actions allow only matching threads, filter outside-project data and start threads in their own project (`viewer/app/project-lead.js:15`, `viewer/app/project-lead.js:45`, `viewer/app/project-lead-actions.js:20`, `viewer/app/project-lead-actions.js:65`). Their separate clone is refreshed from one repository (`machine/lib/project-lead.js:8`, `machine/lib/project-lead.js:17`). The personal assistant lists project paths and starts a thread with one project and machine (`viewer/app/assistant-actions.js:33`, `viewer/app/assistant-actions.js:65`).

The role contract assumes one thread worktree, one feature branch and one PR (`protocol/app/lead.md:4`, `protocol/app/lead.md:12`, `protocol/app/worker.md:10`, `protocol/app/lead.md:550`). Repository law is read from the root of the agent's own checkout (`protocol/app/repo-law.md:3`); a multi-repository design must account for which checkout's law governs each change.

Not checked: exhaustive UI interactions, all removal and migration cases, connector and Windows bridge behavior, every PR or handoff failure path, and tests. The file list names the boundary paths checked for the flows above, not every behavior in those files.
