---
slug: viewer-scan-thrash
status: confirmed   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-12-09
---

# Stop the viewer re-reading every thread

## What we're building

The viewer service stops reading every saved thread from disk on routine work: agent tool
calls, the once-a-minute background checks, and page polls. It finds the threads it needs
directly. The busiest threads also stop being rewritten as multi-megabyte files on every
small change.

## Why — the problem

On hearth the viewer sits at 50-62% CPU, 2.3 GB of memory, reads 58-85 MB/s from disk
nonstop (1.5 TB in 7.5 hours) and writes about 1.1 MB/s, even after the earlier polling and
cache fixes. There are 423 thread files (about 100 MB, 90 MB of it archived threads), far
more than the in-memory cache holds, so every "look at all threads" reads most of them from
disk again. That happens on every agent `wc.js` / `card.js` call (to work out which thread
the caller belongs to) and in several background checks every minute, two of which then
re-read every thread, archived ones included. Separately, each agent event rewrites its
whole thread file, and active threads have grown to several MB, mostly from the record of
every agent session ever started in them, cards, and sent messages.

## What good looks like

- On hearth, with the same threads, the viewer's disk reads drop from tens of MB/s to near
  idle when nothing is happening, and CPU drops well below its current 50%+.
- An agent's tool call reads only its own thread, not the rest.
- The once-a-minute checks never open archived threads or threads with nothing to check.
- Disk writes per agent event shrink, because the busiest thread files are much smaller.
- Tests fail if any of these hot paths starts reading unrelated or archived thread files
  again.
- Everything that works today keeps working: delivery, duplicate-message protection, chat
  history, handoff and export.

## Not doing

- Changing what any page or card shows.
- Moving thread storage off JSON files or into a database.
- Rewriting the rarely-run callers that scan all threads (startup, one-off exports,
  archive, occasional user actions) beyond the hot ones; in two-part mode those go to the
  follow-up thread.

## Constraints

- Must not lose anything a user can see today in a thread's chat history or exports.
- Handles threads edited while the viewer runs (restarts, handoffs) as well as today.

## Log

Build accepted: approval 95ad2471-d9aa-48b7-a225-b579d5b07a68
Build accepted: approval 0356bba9-1ca3-452b-9fde-c5ab8e49e14f
