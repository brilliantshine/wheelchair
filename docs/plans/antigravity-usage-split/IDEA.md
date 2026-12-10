---
slug: antigravity-usage-split
status: confirmed
mode: thorough
created: 2026-12-09
---

# Split Antigravity model usage

## What we're building

Show two entries on the Models page. Antigravity (Gemini) allows Gemini models, and Antigravity (third party) allows supported Claude and GPT models through Antigravity. Track the two groups' usage separately.

## Why — the problem

Wheelchair shows Antigravity as one entry and reads only its Gemini usage. Someone who wants to run a Claude or GPT model through Antigravity needs to see and use the limit that actually applies to that model.

## What good looks like

- On the Models page, each entry offers the models that belong to it.
- Existing Antigravity Gemini choices keep working as they do today.
- Usage shows the two Antigravity limits separately, so you can see which group has room left. Reaching one group's limit leaves the other available when it still has usage.

## Not doing

This change is scoped to models run through Antigravity. The standalone Claude and GPT entries are outside its scope.

## Constraints

Third-party choices depend on the models and usage information Antigravity exposes.
