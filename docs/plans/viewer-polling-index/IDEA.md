---
slug: viewer-polling-index
status: confirmed
mode: thorough
created: 2026-12-07
---

# Fix viewer polling disk thrash

## What we're building

Keep Threads, Agents, Needs, and Board responsive when the viewer has hundreds of
saved threads. Keep full-thread scans from piling up or pushing active threads
out of memory.

## Why — the problem

On hearth, 391 saved thread files total about 78 MB. Routine page refreshes have
been rereading that history over and over. The viewer was reading about 120 MB
per second, using about 1.8 CPU cores' worth of time, and taking more
than a second even to reject an unauthenticated request.

## What good looks like

- After startup, repeated polls of Threads, Agents, Needs, and Board with
  150–200 saved threads leave unchanged thread bodies on disk and keep active
  threads cached.
- Thread changes and deletions show up in the lists, including changes made
  directly to the saved files.
- Overlapping requests that need full thread bodies share the scan and keep
  the number of simultaneous file reads bounded.

## Constraints

- Keep memory for full thread bodies bounded.
- Preserve API response shapes and visibility, archive, and package filtering.
- Preserve existing guarantees for external edits and deletions.
