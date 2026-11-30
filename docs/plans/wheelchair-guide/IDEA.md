---
slug: wheelchair-guide
status: confirmed   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-11-30
---

# A quick-answer guide to wheelchair

## What we're building

A guide inside the wheelchair repo that says what wheelchair can do and how to approach
common problems with it. It is written for people who use wheelchair, in plain words and
organised by the questions they ask ("Can I…?", "How do I…?"). Thread leads, project
leads and personal assistants answer from the same text.

## Why — the problem

Today there is no place that says what wheelchair can do. A user has to ask an agent, and
when Collin asks a lead or assistant "can wheelchair do this?" or "how should I go about
this?", the agent has to dig through code and role files to answer. That is slow,
costs tokens, and the answer depends on what the agent happened to read.

## What good looks like

- A user can open the guide in the repo and find the answer to "can wheelchair do X?"
  themselves.
- Asking a lead, project lead or assistant "can wheelchair do X?" gets a quick, correct
  answer drawn from the guide, without the agent reading code.
- Asking "how should I approach X?" gets an answer that points at the right wheelchair
  feature or workflow.
- The guide stays true as wheelchair changes.

## Not doing

- Making workers, sub-leads, reviewers, verifiers, mappers or designers use the guide.
- A page in the wheelchair app for reading or searching the guide (could come later).
- Documentation of wheelchair's code for people changing it (that is what the code maps are for).

## Constraints

- Must not noticeably slow down or bloat the starting instructions of the roles that use it.
