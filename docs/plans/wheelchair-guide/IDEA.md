---
slug: wheelchair-guide
status: draft   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-11-30
---

# A quick-answer guide to wheelchair for leads and assistants

## What we're building

A guide inside the wheelchair repo that says what wheelchair can do and how to approach
common problems with it. Only thread leads, project leads and personal assistants use it.

## Why — the problem

Today, when Collin asks one of those agents "can wheelchair do this?" or "how should I go
about this?", the agent has to dig through code and role files to answer. That is slow,
costs tokens, and the answer depends on what the agent happened to read.

## What good looks like

- Asking a lead, project lead or assistant "can wheelchair do X?" gets a quick, correct
  answer drawn from the guide, without the agent reading code.
- Asking "how should I approach X?" gets an answer that points at the right wheelchair
  feature or workflow.
- The guide stays true as wheelchair changes.

## Not doing

- Documentation for workers, sub-leads, reviewers, verifiers, mappers or designers.
- A guide written for people to read directly in place of asking an agent.

## Constraints

- Must not noticeably slow down or bloat the starting instructions of the roles that use it.
