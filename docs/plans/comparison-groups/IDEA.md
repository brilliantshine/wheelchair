---
slug: comparison-groups
status: confirmed
mode: thorough
created: 2026-12-09
---

# Group built-versus-mockup comparisons

## What we're building

When a build or verification report shares screenshots in chat, keep that report's screenshots in one group. Show the selected screen's Built screenshot with its matching Mockup when available.

## Why — the problem

A report can share screenshots for several screens. Separate images make it hard to tell which screenshots belong to the same report, find a screen again, and see what the report said about how it compares to the agreed design.

## What good looks like

- Each shared report with screenshots gets one group. Separate reports and attempts remain easy to tell apart.
- A named screen list lets you switch between pairs. Chat shows one pair at a time and any comparison status comes from that report's evidence.
- If one file is missing, the other file and the other screens are still useful. A retry does not duplicate the report in chat.

## Not doing

- Redesigning designer replies, the Mockups overlay, or design approval.
- Changing when tasks are accepted, when verification runs, or how a verification result is decided.
- Preserving comparison group history through archive and handoff. That work moves to **Keep comparison groups through archive and handoff**, saved on follow-up card `b2daceb9-32e0-41c0-933a-8734afbdb7f3`.

## Constraints

- Follow the approved phone and desktop comparison mockups and reuse the screen list from the parent feature.
- Carry forward the parent plan's comparison publication and retry decisions. Keep existing screenshot links usable when their files are available.

Parent references: [plan and Review Rounds](../mockup-replies/PLAN.md), [phone mockup](../mockup-replies/artifacts/mockup-compare-phone-v3.html), and [desktop mockup](../mockup-replies/artifacts/mockup-compare-desktop-v3.html).

<!-- Approval card 8dc345b5-612c-40f7-97bb-2c4dc3db3ec3 is bound to PLAN.md revision 4961db9c072db5c197d6c3c8d90e7bf6f620682a. Ready check passed for the hub machine, matching service version, and Codex preflight. -->

Build accepted: approval 8dc345b5-612c-40f7-97bb-2c4dc3db3ec3
