---
slug: root-cause-fixes
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-23
---

# Fixes that find the cause, and builds that are solid

## What we're building

Two changes to how wheelchair's agents work. First, before fixing anything, the agent works
out and writes down what actually broke and why the fix belongs where it goes, and the
check after the fix confirms that the fix deals with that cause, not only that the symptom
went away. Second, when building something new, the plan says which part of the code owns
each new rule, and reviews and checks catch shortcuts, so the result is solid rather than
just working.

## Why — the problem

Wheelchair sometimes fixes a problem without understanding its root cause. It adds a
band-aid on top that mostly works, such as an extra special case or a retry, and the real
problem stays and builds up as technical debt. Today nothing in the rules asks for the
cause, and the checkers only confirm that the symptom is gone.

New features have a similar habit: they get built to work quickly rather than to be solid.
Plans rarely say where new logic should live, so it lands wherever is handiest, and nothing
in review or checking looks for shortcuts like duplicated rules or bolted-on special cases.

## What good looks like

- A fix comes with a short, readable note: what broke, where, and why the fix goes there.
- A fix that only hides a symptom fails its check rather than being pushed.
- A plan for something new says where each new rule lives, and the build follows it.
- A build that duplicates a rule, puts logic in the wrong place or bolts on a special case
  fails its check rather than being pushed.
- Small, obvious fixes and small features don't get noticeably slower.

## Not doing

- Revisiting past fixes or features to find old band-aids.
- Handling more rare edge cases. "Solid" is about how the cases we handle are built, not
  about handling more of them.

## Constraints

- Works within the existing roles, cards and stages; no new role.
