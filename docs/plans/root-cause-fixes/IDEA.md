---
slug: root-cause-fixes
status: draft   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-23
---

# Fixes that find the cause first

## What we're building

A change to how wheelchair's agents fix problems. Before changing anything, the agent works
out and writes down what actually broke and why the fix belongs where it goes. The check
after the fix confirms that the fix deals with that cause, not only that the symptom went away.

## Why — the problem

Wheelchair sometimes fixes a problem without understanding its root cause. It adds a
band-aid on top that mostly works, such as an extra special case or a retry, and the real
problem stays and builds up as technical debt. Today nothing in the rules asks for the
cause, and the checkers only confirm that the symptom is gone.

## What good looks like

- A fix comes with a short, readable note: what broke, where, and why the fix goes there.
- A fix that only hides a symptom fails its check rather than being pushed.
- Small, obvious fixes don't get noticeably slower.

## Not doing

- Making new features "solid by default" (where new logic lives, catching shortcuts in
  builds). That's a separate follow-up.
- Revisiting past fixes to find old band-aids.

## Constraints

- Works within the existing roles, cards and stages; no new role.
