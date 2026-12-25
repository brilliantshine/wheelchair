---
slug: verification-gap-details
status: confirmed   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-12-23
---

# See the gaps each verification pass found

## What we're building

When a build or fix is checked, each verification pass should show Collin the gaps it
found and what happened to each one, instead of only a count.

## Why — the problem

Today the progress line says things like "attempt 2 · 3 gaps, 1 fixed". The gaps
themselves sit in files Collin can't open from the app, or nowhere at all (for small
fixes). Gaps judged too rare to fix are set aside silently. Collin can't tell what the
checking actually caught or whether the outcome is trustworthy.

## What good looks like

- During and after a build, Collin can open any verification pass and read the gaps it
  raised, in plain words.
- Each gap shows what happened to it: fixed, set aside as too rare, deferred to the
  follow-up, or still open.
- Earlier passes stay viewable after later ones run.

## Not doing

- Changing how verification decides what is a gap, or how many attempts a fix gets.
- Letting Collin act on individual gaps from this view (it is for reading).

## Constraints

- Readable on a phone.
