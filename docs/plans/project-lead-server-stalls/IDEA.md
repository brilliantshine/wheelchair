---
slug: project-lead-server-stalls
status: confirmed
mode: thorough
created: 2026-12-02
---

# Stop Project Leads from Stalling the Server

## What we're building

Fix the bottlenecks in the wheelchair viewer server that cause the app to become sluggish or freeze whenever a Project Lead is messaged or inspects threads in its project. Keep the existing cross-project privacy boundary intact while making Project Lead actions and startup fast and non-blocking.

## Why — the problem

On a project with many threads (such as `wheelchair`), asking a Project Lead to do something immediately makes the web app sluggish:

- Listing or inspecting threads as a Project Lead runs an expensive synchronous privacy scan over every thread in the project from disk, freezing the viewer server for all browser tabs and agent callbacks while it runs.
- Messaging a stopped Project Lead holds that thread's lock across its entire lazy startup (preflight, session launch, and git setup), which stalls the Threads and Agents lists while they wait on every visible thread's lock.
- Long-lived, unarchivable Project Lead threads accumulate historical sessions that may also add polling overhead on every chat refresh.

## What good looks like

- Asking a Project Lead to list or inspect threads in a large project does not cause noticeable pauses or freezes in the Threads, Agents, or thread chat pages.
- Messaging a stopped Project Lead wakes it up without stalling the Threads list or other pages while it starts.
- Project Leads still cannot see any thread IDs, project paths, session names, PR URLs, or cross-thread messages belonging to other projects.

## Not doing

- Not changing how the machine service runs `tmux` or Codex preflight (separate concern unless directly required).
- Not changing the Project Lead's capabilities, permissions, or UI layout.
- Not adding archiving for Project Lead threads.

## Constraints

- Cross-project isolation for Project Leads must remain at least as strict as today; no outside project data may leak through thread lists, thread details, chat items, or board responses.
- Works on Node 20 (the always-on service) and Node 26, with no new runtime dependencies in `viewer/`.
