---
slug: reliable-thread-status
status: confirmed
mode: thorough
created: 2026-12-02
---

# Reliable thread status across the app

## What we're building

A single, trustworthy thread status that accurately reflects where every thread actually is—from idea through building, verifying, verified, done, and merged—and shows the same story everywhere in the app (thread sidebar, thread page, Projects, and Agents).

## Why — the problem

Thread status is currently unreliable to read, especially late in a thread's lifecycle around Verified and Done:
- Planned threads jump to `Done` before their pull request is pushed, checked, or finished, turning green while checks may still be running or failing.
- Planned threads never show `Verified` in the sidebar, while small fixes do.
- After a thread finishes or merges, its pinned bar at the top stays stuck on `Verified` (or `Building` when verification was skipped).
- Merged standalone threads never show `Merged` in the sidebar or Projects, and turn amber as "Done · needs you" until the merged notice is dismissed.
- Fixes made on an open pull request after `Done` keep showing `Done` while work and checks are actively running.
- Temporary refresh hiccups or out-of-order updates can blank out planned thread statuses in the sidebar, archived planned threads lose their stage, and the thread header and Agents page disagree with the sidebar.

## What good looks like

- At any moment, glancing at the thread sidebar, a thread's own page, the Projects page, or the Agents page tells the same true story about where a thread is.
- A thread does not show `Done` until its work is actually pushed, ready, and finished (not while pull request checks or repairs are still running).
- Both planned builds and small fixes show `Verified` once checks pass before `Done`, and stale progress bars clear once finished or merged.
- Merged threads read clearly as `Merged` rather than looking like a `Done` thread waiting on you.
- Fixes after `Done` visibly reflect that the thread is actively working or re-verifying rather than looking finished.
- Status does not blank out on a transient refresh hiccup or disagree across views, including for remote machines, archived threads, and multi-repo or package threads.

## Not doing

- Redesigning the overall layout of the sidebar, thread page, Projects page, or Agents page beyond making status clear and consistent.
- Changing how verification levels work or removing workflow stage gates.
- Adding new workflow stages that do not reflect real user-visible states.

## Constraints

- Must work consistently for planned builds, small fixes, after-done fixes, all verification levels (`full`, `quick`, `skip`), remote machines, archived threads, and multi-repo or package threads.
- Must preserve the plan file's `status:` state-machine gates that agent stages rely on.
- Must keep existing tests passing and cover the status transitions with automated tests.
